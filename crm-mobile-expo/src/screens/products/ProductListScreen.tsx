import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { listProducts } from '@/api/products.api';
import { ResponsiveGrid } from '@/components/common/ResponsiveGrid';
import { ScreenState } from '@/components/common/ScreenState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { PressableScale } from '@/components/motion/PressableScale';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import type { AppStackParamList } from '@/navigation/types';
import { HeaderButton, PlatformPage, SearchBox, useLoad } from '@/screens/platform/PlatformKit';
import { useTheme, useThemedStyles } from '@/theme/ThemeProvider';
import type { Theme } from '@/theme/types';
import type { Product } from '@/types';
import { useCan } from '@/utils/permissions';

const LOW_STOCK = 10;

/** Price list and stock. Employees can look, not change (the server agrees). */
export function ProductListScreen() {
  const canManage = useCan('product.manage');
  const navigation = useNavigation<NativeStackNavigationProp<AppStackParamList>>();
  const { data, error, busy, reload } = useLoad(listProducts, []);
  useRefreshOnFocus(reload);
  const [query, setQuery] = useState('');

  const all = data ?? [];
  const text = query.trim().toLowerCase();
  const shown = all.filter(p => `${p.name} ${p.category ?? ''} ${p.sku ?? ''}`.toLowerCase().includes(text));
  const low = all.filter(p => p.stockQty <= LOW_STOCK).length;

  return (
    <PlatformPage
      title="Products"
      subtitle={data ? `${data.length} product${data.length === 1 ? '' : 's'}${low ? ` · ${low} low or out of stock` : ''}` : undefined}
      icon="cube-outline"
      right={canManage ? <HeaderButton icon="add" label="Add product" text="Product" onPress={() => navigation.navigate('ProductForm')} /> : undefined}
      toolbar={<SearchBox value={query} onChange={setQuery} placeholder="Search name, category or SKU" />}
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {shown.length === 0 ? (
        <ScreenState kind="empty" title={all.length ? 'No product found' : 'No products yet'} message={all.length ? 'Try another name or category.' : canManage ? 'Add your first product to use it on bills.' : 'Products added by your team will appear here.'} />
      ) : null}
      <ResponsiveGrid gap={14}>
        {shown.map(p => (
          <ProductCard key={p.id} product={p} onPress={canManage ? () => navigation.navigate('ProductForm', { product: p }) : undefined} />
        ))}
      </ResponsiveGrid>
    </PlatformPage>
  );
}

function ProductCard({ product: p, onPress }: { product: Product; onPress?: () => void }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [label, tone] = p.stockQty <= 0 ? (['Out of stock', 'danger'] as const) : p.stockQty <= LOW_STOCK ? (['Low stock', 'warning'] as const) : (['In stock', 'success'] as const);
  return (
    <PressableScale onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={onPress ? `Edit ${p.name}` : p.name} style={styles.card}>
      <View style={styles.icon}>
        <Ionicons name="cube-outline" size={20} color={theme.colors.primary} />
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>
          {p.name}
        </Text>
        <Text style={styles.muted} numberOfLines={1}>
          {[p.category ?? 'No category', p.sku].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.foot}>
          <Text style={styles.price}>{`₹${p.price.toLocaleString('en-IN')}`}</Text>
          <StatusBadge label={`${label} · ${p.stockQty}`} tone={tone} />
        </View>
      </View>
    </PressableScale>
  );
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    card: { flexDirection: 'row', gap: 12, backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, padding: 16, marginBottom: 14 },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primaryLight },
    body: { flex: 1, minWidth: 0 },
    name: { color: theme.colors.text, fontSize: 15.5, fontWeight: '700' },
    muted: { color: theme.colors.textMuted, fontSize: 13, marginTop: 2 },
    foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 },
    price: { color: theme.colors.text, fontSize: 18, fontWeight: '800' },
  });
