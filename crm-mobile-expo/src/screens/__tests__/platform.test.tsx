import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

const mockTokens = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k: string, v: string) => void mockTokens.set(k, v)),
  getItemAsync: jest.fn(async (k: string) => mockTokens.get(k) ?? null),
  deleteItemAsync: jest.fn(async (k: string) => void mockTokens.delete(k)),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (fn: () => void) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(fn, []);
  },
  useNavigation: () => ({ addListener: () => () => undefined }),
}));

import { apiClient, setOnSessionExpired } from '@/api/client';
import { activityText, setOnPlatformExpired } from '@/api/platform.api';
import authReducer, { login, logout } from '@/redux/slices/authSlice';
import brandingReducer from '@/redux/slices/brandingSlice';
import platformReducer, { platformExpired } from '@/redux/slices/platformSlice';
import { hasEdgeSpaces, PASSWORD_RULES, passwordScore } from '@/screens/auth/components/PasswordStrength';
import { RegisterScreen } from '@/screens/auth/RegisterScreen';
import { passwordProblems } from '@/screens/auth/ResetPasswordScreen';
import { PlatformCompaniesScreen } from '@/screens/platform/PlatformCompaniesScreen';
import { PlatformHomeScreen } from '@/screens/platform/PlatformHomeScreen';
import { PlatformLoginScreen } from '@/screens/platform/PlatformLoginScreen';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { cityRule } from '@/utils/india';

const makeStore = () => configureStore({ reducer: { auth: authReducer, branding: brandingReducer, platform: platformReducer } });
type Store = ReturnType<typeof makeStore>;

/** Answers requests like the backend; anything not listed is a 404. */
type Reply = { status: number; data: unknown };
let replies: Record<string, (config: InternalAxiosRequestConfig) => Reply>;
const calls: InternalAxiosRequestConfig[] = [];

const adapter = async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
  calls.push(config);
  const path = String(config.url).replace(/^https?:\/\/[^/]+\/api\/v1/, '');
  const { status, data } = replies[path]?.(config) ?? { status: 404, data: { error: 'Route not found' } };
  const response = { status, data, statusText: '', headers: {}, config } as AxiosResponse;
  if (status >= 400) throw new AxiosError('failed', undefined, config, null, response);
  return response;
};

const nav = { navigate: jest.fn(), goBack: jest.fn() };
// Screens only use navigate/goBack; the rest of the typed prop is not needed here.
const show = (store: Store, ui: ReactElement) =>
  render(
    <Provider store={store}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <ThemeProvider>{ui}</ThemeProvider>
      </SafeAreaProvider>
    </Provider>,
  );

const staff = { OWNER: 1, ADMIN: 2, MANAGER: 3, SALES: 4, EMPLOYEE: 5, total: 15, active: 14 };
const company = { id: 'c1', name: 'Alpha Mills', code: 'alpha-mills', state: 'Gujarat', city: 'Surat', currency: 'INR', createdAt: '2026-01-05T00:00:00Z', owner: { name: 'Olivia', email: 'o@x.test', phone: null }, staff, revenue: 150000, invoiced: 200000, subscription: { planId: 'p1', plan: 'Growth', status: 'TRIAL', endsAt: '2027-01-21T00:00:00Z', seats: 0, lapsed: false, userLimit: 50, suspended: false } };

beforeEach(() => {
  mockTokens.clear();
  calls.length = 0;
  replies = {};
  nav.navigate.mockClear();
  axios.defaults.adapter = adapter;
  apiClient.defaults.adapter = adapter;
});

describe('sign-in error stays on screen', () => {
  it('a refused password is not treated as an expired session', async () => {
    const store = makeStore();
    setOnSessionExpired(() => void store.dispatch(logout()));
    replies['/auth/login'] = () => ({ status: 401, data: { error: 'Invalid email or password' } });
    await store.dispatch(login({ email: 'a@x.test', password: '   Passw0rd' }) as never);
    // Give a wrongly started sign-out the time to wipe the message.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(store.getState().auth.error).toBe('Invalid email or password');
    expect(store.getState().auth.status).toBe('unauthenticated');
    // The password is sent exactly as typed: never trimmed into the right one.
    expect(JSON.parse(String(calls[0].data)).password).toBe('   Passw0rd');
    expect(calls).toHaveLength(1);
  });

  it('a real expired session still signs out', async () => {
    const expired = jest.fn();
    setOnSessionExpired(expired);
    replies['/users'] = () => ({ status: 401, data: { error: 'Session is no longer valid' } });
    await expect(apiClient.get('/users')).rejects.toBeTruthy();
    expect(expired).toHaveBeenCalled();
  });
});

describe('password and city rules match the server', () => {
  it('spaces at the edges and too long passwords are problems', () => {
    expect(hasEdgeSpaces('Passw0rd')).toBe(false);
    expect(hasEdgeSpaces('Pass w0rd')).toBe(false);
    for (const p of [' Passw0rd', 'Passw0rd ', `${' '.repeat(124)}Passw0rd`]) {
      expect(hasEdgeSpaces(p)).toBe(true);
      expect(PASSWORD_RULES.every(r => r.test(p))).toBe(false);
      expect(passwordProblems(p).length).toBeGreaterThan(0);
      expect(passwordScore(p)).toBe(0);
    }
    expect(passwordProblems('Passw0rd')).toEqual([]);
    expect(passwordProblems(`P1${'a'.repeat(71)}`)).toContain('at most 72 characters');
  });

  it('city', () => {
    for (const ok of ['Surat', 'New Delhi', 'Leh (Ladakh)', 'સુરત']) expect(cityRule(ok)).toBeUndefined();
    for (const bad of ['', ' ', 'S', '12345', '<b>']) expect(cityRule(bad)).toBeTruthy();
  });
});

describe('registration', () => {
  it('asks for company, state and city before going on', async () => {
    await show(makeStore(), <RegisterScreen navigation={nav as never} route={{} as never} />);
    await fireEvent.press(screen.getByText('Continue'));
    expect(screen.getByText('Company name is required')).toBeTruthy();
    expect(screen.getByText('State is required')).toBeTruthy();
    expect(screen.getByText('City is required')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Company name'), '12345');
    expect(screen.getByText('Company name must contain letters')).toBeTruthy();
  });
});

describe('master admin', () => {
  it('shows why sign-in was refused, then signs in', async () => {
    const store = makeStore();
    replies['/platform/auth/login'] = () => ({ status: 401, data: { error: 'Invalid email or password' } });
    await show(store, <PlatformLoginScreen navigation={nav as never} route={{} as never} />);
    await fireEvent.press(screen.getByText('Sign in as master admin'));
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(calls).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText('E-mail'), ' Master@X.test ');
    await fireEvent.changeText(screen.getByLabelText('Password'), ' Passw0rd');
    expect(screen.getByText('Your password starts or ends with a space')).toBeTruthy();
    await fireEvent.press(screen.getByText('Sign in as master admin'));
    await waitFor(() => expect(screen.getByText('Invalid email or password')).toBeTruthy());
    expect(store.getState().platform.admin).toBeNull();

    replies['/platform/auth/login'] = () => ({ status: 200, data: { accessToken: 't1', admin: { id: 'm1', name: 'Mona', email: 'master@x.test', lastLoginAt: null } } });
    await fireEvent.changeText(screen.getByLabelText('Password'), 'Passw0rd');
    await fireEvent.press(screen.getByText('Sign in as master admin'));
    await waitFor(() => expect(store.getState().platform.admin?.name).toBe('Mona'));
    expect(JSON.parse(String(calls.at(-1)!.data))).toEqual({ email: 'master@x.test', password: 'Passw0rd' });
    expect(mockTokens.get('crm_platform_token')).toBe('t1');
  });

  it('home shows companies, all five roles, money and states; a state opens its companies', async () => {
    replies['/platform/overview'] = () => ({
      status: 200,
      data: {
        companies: { total: 3, newLast30Days: 1, withoutLocation: 1 },
        staff,
        records: { customers: 11, leads: 12, deals: 13, dealsWon: 6, quotations: 17, invoices: 18, tasks: 19, tasksDone: 7, teams: 8 },
        revenue: [{ currency: 'INR', revenue: 150000, invoiced: 200000 }, { currency: 'USD', revenue: 900, invoiced: 900 }],
        monthlyRevenue: [{ month: '2026-12', revenue: 150000 }],
        states: [{ state: 'Gujarat', companies: 2, staff: 10, revenue: 150000, cities: [{ city: 'Surat', companies: 2 }] }, { state: null, companies: 1, staff: 5, revenue: 0, cities: [] }],
        newest: [],
      },
    });
    await show(makeStore(), <PlatformHomeScreen navigation={nav as never} route={{} as never} />);
    await waitFor(() => expect(screen.getByLabelText('Companies: 3')).toBeTruthy());
    for (const label of ['All staff: 15', 'Owners: 1', 'Admins: 2', 'Managers: 3', 'Salespeople: 4', 'Employees: 5', 'Money received: ₹1.5L']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.getByText('+ USD 900')).toBeTruthy();
    expect(screen.getByText('Surat (2)')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Gujarat: 2 companies'));
    expect(nav.navigate).toHaveBeenCalledWith('PlatformCompanies', { state: 'Gujarat' });
  });

  it('companies: filter, empty result and error with retry', async () => {
    replies['/platform/companies'] = () => ({ status: 500, data: { error: 'Internal server error' } });
    await show(makeStore(), <PlatformCompaniesScreen navigation={nav as never} route={{ params: { state: 'Gujarat' } } as never} />);
    await waitFor(() => expect(screen.getByText('Internal server error')).toBeTruthy());
    replies['/platform/companies'] = c => ({ status: 200, data: c.params.search ? { items: [], total: 0, page: 1, pageSize: 20 } : { items: [company], total: 1, page: 1, pageSize: 20 } });
    await fireEvent.press(screen.getByText('Try again'));
    await waitFor(() => expect(screen.getByText('Alpha Mills')).toBeTruthy());
    expect(calls.at(-1)!.params).toMatchObject({ state: 'Gujarat', sort: 'newest', page: 1 });
    await fireEvent.press(screen.getByLabelText('Open Alpha Mills'));
    expect(nav.navigate).toHaveBeenCalledWith('PlatformCompany', { id: 'c1', name: 'Alpha Mills' });
    await fireEvent.changeText(screen.getByLabelText('Search name, company code or city'), 'zzz');
    await waitFor(() => expect(screen.getByText('No companies found')).toBeTruthy());
  });

  it('an ended session returns to sign-in', async () => {
    const store = makeStore();
    setOnPlatformExpired(() => void store.dispatch(platformExpired()));
    mockTokens.set('crm_platform_token', 'old');
    replies['/platform/overview'] = () => ({ status: 401, data: { error: 'Session is no longer valid' } });
    await show(store, <PlatformHomeScreen navigation={nav as never} route={{} as never} />);
    await waitFor(() => expect(mockTokens.has('crm_platform_token')).toBe(false));
  });

  it('describes activity in plain words', () => {
    expect(activityText({ action: 'work.lead.status_changed', label: 'Ravi' })).toBe('Lead status changed · Ravi');
    expect(activityText({ action: 'user.created', label: null })).toBe('User created');
  });
});
