import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';

import { getApiErrorMessage } from '@/api/client';
import * as api from '@/api/platform.api';
import { getPlatformToken, savePlatformToken } from '@/storage/secureStorage';

/** Master admin session. Independent of the company session (authSlice). */
interface PlatformState {
  /** The saved sign-in has been checked. */
  ready: boolean;
  admin: api.PlatformAdmin | null;
  isSubmitting: boolean;
  error: string | null;
}

const initialState: PlatformState = { ready: false, admin: null, isSubmitting: false, error: null };

export const platformHydrate = createAsyncThunk('platform/hydrate', async () => {
  if (!(await getPlatformToken())) return null;
  try {
    return await api.platformMe();
  } catch {
    return null;
  }
});

export const platformLogin = createAsyncThunk('platform/login', async (input: { email: string; password: string }, { rejectWithValue }) => {
  try {
    const { accessToken, admin } = await api.platformLogin(input.email, input.password);
    await savePlatformToken(accessToken);
    return admin;
  } catch (err) {
    return rejectWithValue(getApiErrorMessage(err, 'Sign-in failed'));
  }
});

export const platformLogout = createAsyncThunk('platform/logout', async () => {
  // Best effort on the server; this device always signs out.
  await api.platformLogout().catch(() => undefined);
  await savePlatformToken(null);
});

/** The server no longer accepts the token. */
export const platformExpired = createAsyncThunk('platform/expired', () => savePlatformToken(null));

const slice = createSlice({
  name: 'platform',
  initialState,
  reducers: {
    clearPlatformError(state) {
      state.error = null;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(platformHydrate.fulfilled, (state, action) => {
        state.ready = true;
        state.admin = action.payload;
      })
      .addCase(platformHydrate.rejected, state => {
        state.ready = true;
      })
      .addCase(platformLogin.pending, state => {
        state.isSubmitting = true;
        state.error = null;
      })
      .addCase(platformLogin.fulfilled, (state, action) => {
        state.isSubmitting = false;
        state.admin = action.payload;
      })
      .addCase(platformLogin.rejected, (state, action) => {
        state.isSubmitting = false;
        state.error = (action.payload as string) ?? 'Sign-in failed';
      })
      .addCase(platformLogout.fulfilled, state => {
        state.admin = null;
      })
      .addCase(platformExpired.fulfilled, state => {
        state.admin = null;
      });
  },
});

export const { clearPlatformError } = slice.actions;
export default slice.reducer;
