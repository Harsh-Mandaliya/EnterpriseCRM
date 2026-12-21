import { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { listPeople } from '@/api/platform.api';
import { Panel } from '@/components/common/Panel';
import { ScreenState } from '@/components/common/ScreenState';
import type { PlatformStackParamList } from '@/navigation/PlatformNavigator';
import { Chips, MoreButton, PersonRow, PlatformPage, ROLE_META, ROLE_ORDER, SearchBox, useDebounced, usePagedList } from '@/screens/platform/PlatformKit';
import type { Role } from '@/types';

type Props = NativeStackScreenProps<PlatformStackParamList, 'PlatformPeople'>;

const ROLES: { value: Role | 'ALL'; label: string }[] = [{ value: 'ALL', label: 'Everyone' }, ...ROLE_ORDER.map(value => ({ value, label: ROLE_META[value].plural }))];

/** People of one company, or of all of them, by role. */
export function PlatformPeopleScreen({ navigation, route }: Props) {
  const { companyId, companyName } = route.params ?? {};
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<Role | 'ALL'>(route.params?.role ?? 'ALL');
  const search = useDebounced(query);
  const { data, error, busy, reload, more, loadingMore, hasMore } = usePagedList(
    page => listPeople({ companyId, search: search || undefined, role: role === 'ALL' ? undefined : role, page }),
    [companyId, search, role],
  );

  return (
    <PlatformPage
      title={companyName ? 'People' : 'All people'}
      subtitle={[companyName ?? 'Every company', data ? `${data.total} found` : null].filter(Boolean).join(' · ')}
      icon="people-outline"
      onBack={navigation.goBack}
      toolbar={
        <>
          <SearchBox value={query} onChange={setQuery} placeholder="Search name, e-mail or job title" busy={busy && Boolean(data)} />
          <Chips label="Role" options={ROLES} value={role} onChange={setRole} />
        </>
      }
      loaded={Boolean(data)}
      error={error}
      busy={busy}
      onReload={reload}
    >
      {data?.items.length === 0 ? (
        <ScreenState kind="empty" title="Nobody found" message="Try another name or role." />
      ) : (
        <Panel title={role === 'ALL' ? 'Everyone' : ROLE_META[role].plural} icon="people-outline">
          {data?.items.map(p => {
            const company = companyId ? undefined : p.company;
            return <PersonRow key={p.id} person={p} onCompany={company ? () => navigation.navigate('PlatformCompany', { id: company.id, name: company.name }) : undefined} />;
          })}
        </Panel>
      )}
      {data && hasMore ? <MoreButton shown={data.items.length} total={data.total} busy={loadingMore} onPress={more} /> : null}
    </PlatformPage>
  );
}
