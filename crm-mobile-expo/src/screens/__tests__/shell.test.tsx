import type { ReactElement } from 'react';
import { Text } from 'react-native';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

// Jest runs on Node; the app's tsconfig has no Node types.
declare const require: (id: string) => any;
declare const __dirname: string;
const fs: { readFileSync(file: string, encoding: string): string } = require('fs');
const path: { join(...parts: string[]): string } = require('path');

let mockWidth = 1280;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: mockWidth, height: 800, scale: 1, fontScale: 1 }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-secure-store', () => ({ setItemAsync: jest.fn(async () => undefined), getItemAsync: jest.fn(async () => null), deleteItemAsync: jest.fn(async () => undefined) }));

import { AppShell } from '@/components/layout/AppShell';
import { companyMenu, PLATFORM_MENU } from '@/components/layout/menu';
import { HeroHeader } from '@/components/graphics/HeroHeader';
import { useResponsive } from '@/hooks/useResponsive';
import authReducer from '@/redux/slices/authSlice';
import brandingReducer from '@/redux/slices/brandingSlice';
import { ThemeProvider } from '@/theme/ThemeProvider';
import type { Me, Role } from '@/types';
import { canOpen, MODULE_KEYS, ROUTE_MODULE } from '@/utils/modules';

const FILES: Record<Role, string> = { OWNER: 'Owner', ADMIN: 'Admin', MANAGER: 'Manager', SALES: 'Sales', EMPLOYEE: 'Employee' };
const ROLES = Object.keys(FILES) as Role[];
const routesOf = (file: string) => new Set([...fs.readFileSync(path.join(__dirname, '..', '..', 'navigation', `${file}Navigator.tsx`), 'utf8').matchAll(/name="(\w+)"/g)].map(m => m[1]));
const user = (modules?: string[]) => (modules ? { access: { modules, plan: 'Starter', status: 'ACTIVE', endsAt: null, lapsed: false } } : {}) as Pick<Me, 'access'>;

describe('menus', () => {
  it('every item of every role opens a screen that role has', () => {
    for (const role of ROLES) {
      const routes = routesOf(FILES[role]);
      const menu = companyMenu(role, () => true);
      const missing = [...menu.sections.flatMap(s => s.items.map(i => i.route)), ...menu.quick, menu.home].filter(r => !routes.has(r));
      expect({ role, missing }).toEqual({ role, missing: [] });
    }
    const platform = routesOf('Platform');
    expect([...PLATFORM_MENU.sections.flatMap(s => s.items.map(i => i.route)), ...PLATFORM_MENU.quick].filter(r => !platform.has(r))).toEqual([]);
  });

  it('admin pages stay away from the other roles', () => {
    for (const role of ['MANAGER', 'SALES', 'EMPLOYEE'] as Role[]) {
      const routes = companyMenu(role, () => true).sections.flatMap(s => s.items.map(i => i.route));
      for (const r of ['UserManagement', 'RolesPermissions', 'PlanBilling', 'CompanyBilling']) expect(routes).not.toContain(r);
    }
  });

  it('features that are switched off disappear, the basics stay', () => {
    const menu = companyMenu('OWNER', r => canOpen(user(['customers', 'leads']), r));
    const routes = menu.sections.flatMap(s => s.items.map(i => i.route));
    for (const gone of ['Pipeline', 'InvoiceList', 'AiCenter', 'Reports', 'Calendar']) expect(routes).not.toContain(gone);
    for (const kept of ['Dashboard', 'CustomerList', 'LeadList', 'Activities', 'UserManagement', 'PlanBilling', 'Profile']) expect(routes).toContain(kept);
    expect(menu.quick).toEqual(['CustomerList']);
  });

  it('an older server that sends no access hides nothing', () => {
    expect(canOpen(user(), 'AiCenter')).toBe(true);
    expect(canOpen(null, 'AiCenter')).toBe(true);
  });

  it('knows the same features as the server', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'crm-backend-mongo', 'src', 'models', 'Subscription.model.ts'), 'utf8');
    const list = server.slice(server.indexOf('export const MODULES = ['), server.indexOf('] as const;'));
    expect([...list.matchAll(/'(\w+)'/g)].map(m => m[1]).sort()).toEqual([...MODULE_KEYS].sort());
    for (const key of Object.values(ROUTE_MODULE)) expect(MODULE_KEYS).toContain(key);
  });
});

describe('headers', () => {
  const read = (...parts: string[]) => fs.readFileSync(path.join(__dirname, '..', '..', ...parts), 'utf8');

  it('no screen has two headers, and none is without one', () => {
    const wrong: string[] = [];
    for (const file of Object.values(FILES)) {
      const source = read('navigation', `${file}Navigator.tsx`);
      const hiddenByDefault = /screenOptions=\{\{[^}]*headerShown: false/.test(source);
      const imports = new Map([...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@\/(screens\/[^']+)'/g)].flatMap(m => m[1].split(',').map(n => [n.trim(), m[2]] as const)));
      for (const block of source.split('<Stack.Screen').slice(1)) {
        const name = block.match(/name="(\w+)"/)![1];
        const component = block.match(/component=\{\s*(\w+)/)![1];
        const own = /<(HeroHeader|PlatformPage|FormScreen|DashboardPage)\b/.test(read(`${imports.get(component)}.tsx`));
        const options = block.slice(0, block.indexOf('/>'));
        const shown = /headerShown:\s*true/.test(options) || (!/headerShown:\s*false/.test(options) && !hiddenByDefault);
        if (own === shown) wrong.push(`${file}: ${name} has ${own ? 'two headers' : 'no header'}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('frame', () => {
  const onNavigate = jest.fn();
  const onSignOut = jest.fn();
  beforeEach(() => {
    onNavigate.mockClear();
    onSignOut.mockClear();
  });

  const Page = ({ onBack }: { onBack?: () => void }) => {
    const { width } = useResponsive();
    return (
      <>
        <HeroHeader title="Page title" onBack={onBack} />
        <Text>{`page is ${width} wide`}</Text>
      </>
    );
  };
  const show = async (route: string, page: ReactElement = <Page onBack={() => undefined} />) =>
    render(
      <Provider store={configureStore({ reducer: { auth: authReducer, branding: brandingReducer } })}>
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: mockWidth, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <ThemeProvider>
            <AppShell menu={companyMenu('OWNER', () => true)} brand={{ name: 'Alpha Mills', caption: 'Growth plan' }} person={{ name: 'Olivia', role: 'Owner' }} route={route} onNavigate={onNavigate} onSignOut={onSignOut}>
              {page}
            </AppShell>
          </ThemeProvider>
        </SafeAreaProvider>
      </Provider>,
    );

  it('desktop: sidebar with the company, folds to icons, and the page gets the rest of the width', async () => {
    mockWidth = 1280;
    await show('InvoiceList');
    expect(screen.getByText('Alpha Mills')).toBeTruthy();
    expect(screen.getByText('page is 1032 wide')).toBeTruthy();
    expect(screen.queryByLabelText('Menu')).toBeNull();
    expect(screen.queryByLabelText('Go back')).toBeNull(); // a menu page needs no back button
    await fireEvent.press(screen.getByLabelText('Customers'));
    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ route: 'CustomerList' }));
    await fireEvent.press(screen.getByLabelText('Collapse menu'));
    expect(screen.getByText('page is 1208 wide')).toBeTruthy();
    expect(screen.queryByText('Alpha Mills')).toBeNull();
    expect(screen.getByLabelText('Customers')).toBeTruthy(); // still named for screen readers
    await fireEvent.press(screen.getByLabelText('Sign out'));
    expect(onSignOut).toHaveBeenCalled();
  });

  it('phone: bottom bar with the main pages, everything else in the drawer', async () => {
    mockWidth = 390;
    await show('Dashboard');
    for (const label of ['Home', 'Customers', 'Pipeline', 'Invoices', 'Menu']) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByLabelText('Plan & billing')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Menu'));
    await fireEvent.press(screen.getByLabelText('Plan & billing'));
    expect(onNavigate).toHaveBeenCalledWith(expect.objectContaining({ route: 'PlanBilling' }));
  });

  it('phone: a detail page has a back button and no bottom bar', async () => {
    mockWidth = 390;
    await show('InvoiceDetail');
    expect(screen.queryByLabelText('Menu')).toBeNull();
    expect(screen.getByLabelText('Go back')).toBeTruthy();
  });
});
