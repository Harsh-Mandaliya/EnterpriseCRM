import React, { useEffect, useMemo, useRef, useState } from 'react';

import {
  View,
  StyleSheet,
} from 'react-native';

import { AppSplash, SPLASH_MIN_MS } from '@/components/brand/AppSplash';

import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type LinkingOptions,
  type NavigationState,
  type Theme as NavigationTheme,
  CommonActions,
  type ParamListBase,
  createNavigationContainerRef,
} from '@react-navigation/native';

import { APP_ROLE_LABEL, LockedPage } from '@/components/layout/LockedPage';
import { AppShell } from '@/components/layout/AppShell';
import { companyMenu, PLATFORM_MENU, type MenuItem } from '@/components/layout/menu';
import { canOpen } from '@/utils/modules';
import { confirmAction } from '@/utils/confirm';

import {
  useAppDispatch,
  useAppSelector,
} from '@/hooks/useRedux';

import {
  hydrateSession,
  logout,
} from '@/redux/slices/authSlice';

import {
  loadSavedApiServer,
  setOnSessionExpired,
} from '@/api/client';

import {
  AuthNavigator,
  type AuthStackParamList,
} from '@/navigation/AuthNavigator';

import {
  AdminNavigator,
} from '@/navigation/AdminNavigator';

import {
  OwnerNavigator,
} from '@/navigation/OwnerNavigator';

import {
  ManagerNavigator,
} from '@/navigation/ManagerNavigator';

import {
  SalesNavigator,
} from '@/navigation/SalesNavigator';

import {
  EmployeeNavigator,
} from '@/navigation/EmployeeNavigator';

import { PlatformNavigator } from '@/navigation/PlatformNavigator';
import { setOnPlatformExpired } from '@/api/platform.api';
import { platformExpired, platformHydrate, platformLogout } from '@/redux/slices/platformSlice';

import { useTheme } from '@/theme/ThemeProvider';
import { createThemedStyles } from '@/theme/themeStore';
import { colors } from '@/theme/colors';

import type { Role } from '@/types';


/* ============================================================
   ROLE → NAVIGATOR
============================================================ */

const ROLE_NAVIGATORS: Record<Role, React.ComponentType> = {
  OWNER: OwnerNavigator,
  ADMIN: AdminNavigator,
  MANAGER: ManagerNavigator,
  SALES: SalesNavigator,
  EMPLOYEE: EmployeeNavigator,
};


/* ============================================================
   DEEP LINKS (signed out only)
   The password-reset e-mail links to
   crmmobile://reset-password?token=... (PASSWORD_RESET_URL on
   the backend). On web the same path works on the app origin.
============================================================ */

const AUTH_LINKING: LinkingOptions<AuthStackParamList> = {
  prefixes: ['crmmobile://'],
  config: {
    screens: {
      Login: 'login',
      Register: 'register',
      ForgotPassword: 'forgot-password',
      ResetPassword: 'reset-password',
      MasterAdminLogin: 'master-admin',
    },
  },
};


/* ============================================================
   ROOT NAVIGATOR
============================================================ */

const navigationRef = createNavigationContainerRef<ParamListBase>();

export function RootNavigator() {

  const dispatch = useAppDispatch();

  const theme = useTheme();


  /* ==========================================================
     AUTH STATE
  ========================================================== */

  const authStatus = useAppSelector(
    state => state.auth.status,
  );

  const user = useAppSelector(
    state => state.auth.user,
  );

  const platform = useAppSelector(
    state => state.platform,
  );


  /* ==========================================================
     NAVIGATION STATE ACROSS THEME CHANGES
     ----------------------------------------------------------
     Screens build their styles from the active theme. When the
     theme changes the navigation tree is re-mounted (key) so
     every screen picks up the new tokens, and the saved state
     puts the user back on the screen they were on.
     The saved state is dropped whenever the signed-in
     user/role changes.
  ========================================================== */

  const navigationState = useRef<NavigationState | undefined>(undefined);

  const sessionKey = `${platform.admin?.id ?? '-'}:${authStatus}:${user?.id ?? '-'}:${user?.role ?? '-'}`;
  const lastSessionKey = useRef(sessionKey);

  if (lastSessionKey.current !== sessionKey) {
    lastSessionKey.current = sessionKey;
    navigationState.current = undefined;
  }

  /* The screen on show, for the menu's highlight. */
  const [route, setRoute] = useState<string | null>(null);
  const syncRoute = () => setRoute(navigationRef.getCurrentRoute()?.name ?? null);

  const navigationTheme = useMemo<NavigationTheme>(() => {
    const base = theme.isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: theme.isDark,
      colors: {
        ...base.colors,
        primary: theme.colors.primary,
        background: theme.colors.background,
        card: theme.colors.surface,
        text: theme.colors.text,
        border: theme.colors.border,
        notification: theme.colors.danger,
      },
    };
  }, [theme]);


  /* ==========================================================
     RESTORE SESSION
  ========================================================== */

  // Keep the splash up long enough for its animation, even when the session restores instantly.
  const [splashShown, setSplashShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSplashShown(true), SPLASH_MIN_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {

    // A server chosen on the login screen must be in place before the session is restored.
    loadSavedApiServer().finally(() => {
      dispatch(
        hydrateSession(),
      );
      dispatch(platformHydrate());
    });

    setOnPlatformExpired(() => dispatch(platformExpired()));

    setOnSessionExpired(() => {

      dispatch(
        logout(),
      );

    });

  }, [dispatch]);


  /* ==========================================================
     LOADING
  ========================================================== */

  if (
    !splashShown ||
    !platform.ready ||
    authStatus === 'idle' ||
    authStatus === 'loading' ||
    (authStatus === 'authenticated' && !user)
  ) {

    return <AppSplash />;
  }


  /* ==========================================================
     ROLE BASED NAVIGATION
     Unknown roles fall back to the sign-in flow.
  ========================================================== */

  const Navigator = platform.admin
    ? PlatformNavigator
    : authStatus === 'authenticated' && user
      ? ROLE_NAVIGATORS[user.role] ?? AuthNavigator
      : AuthNavigator;

  const signedIn = Boolean(platform.admin) || Navigator !== AuthNavigator;
  const menu = platform.admin ? PLATFORM_MENU : companyMenu(user?.role ?? 'EMPLOYEE', r => canOpen(user, r));
  const current = route ?? menu.home;

  /** A menu page sits directly on the home page, so "back" always leads home. */
  const openPage = (item: MenuItem) =>
    navigationRef.dispatch(
      CommonActions.reset({
        index: item.route === menu.home ? 0 : 1,
        routes: [{ name: menu.home }, ...(item.route === menu.home ? [] : [{ name: item.route, params: item.params }])],
      }),
    );

  const signOut = async () => {
    if (!(await confirmAction('Sign out?', 'You will need your password to sign in again.', 'Sign out'))) return;
    dispatch(platform.admin ? platformLogout() : logout());
  };

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={syncRoute}
      key={`${theme.key}:${sessionKey}`}
      theme={navigationTheme}
      linking={Navigator === AuthNavigator ? (AUTH_LINKING as LinkingOptions<ParamListBase>) : undefined}
      initialState={navigationState.current}
      onStateChange={state => {
        navigationState.current = state;
        syncRoute();
      }}
    >

      {signedIn ? (
        <AppShell
          menu={menu}
          brand={
            platform.admin
              ? { name: 'EnterpriseCRM Pro', caption: 'Master console' }
              : { name: theme.brand.displayName || user?.company?.name || 'EnterpriseCRM', caption: user?.access?.plan ? `${user.access.plan} plan` : 'Sales · Billing · Teams', logoUrl: theme.brand.logoUrl }
          }
          person={platform.admin ? { name: platform.admin.name, role: 'Master admin' } : { name: user?.name ?? '', role: APP_ROLE_LABEL[user?.role ?? 'EMPLOYEE'] }}
          route={current}
          onNavigate={openPage}
          onSignOut={signOut}
        >
          <Navigator />
          {!platform.admin && !canOpen(user, current) ? <LockedPage route={current} onHome={() => openPage({ label: 'Home', icon: 'home-outline', route: menu.home })} onPlans={menu.sections.some(s => s.items.some(i => i.route === 'PlanBilling')) ? () => openPage({ label: 'Plan & billing', icon: 'card-outline', route: 'PlanBilling' }) : undefined} /> : null}
        </AppShell>
      ) : (
        <Navigator />
      )}

    </NavigationContainer>
  );
}


/* ============================================================
   STYLES
============================================================ */

const styles = createThemedStyles(() => StyleSheet.create({

  loadingContainer: {
    flex: 1,

    alignItems: 'center',

    justifyContent: 'center',

    backgroundColor:
      colors.background,
  },

}));
