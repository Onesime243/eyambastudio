import React, { useEffect, useState } from 'react';
import { get } from '../lib/api.js';
import { useHashRoute, navigate } from '../lib/router.js';
import { useT } from '../i18n/index.js';
import { Button, Spinner, ErrorText } from '../components/ui.js';
import { ServiceList } from '../components/services/ServiceList.js';
import { ServiceEditor } from '../components/services/ServiceEditor.js';
import { ServicePilot } from '../components/services/ServicePilot.js';
import { fmtDate, type ServiceFull } from '../components/services/types.js';

/** Vue Cultes. Routes : #/services (liste + modèles) · #/services/<id> (conducteur) · #/services/<id>/run (pilotage). */
export function ServicesView({ id }: { id?: string; tab?: string }) {
  const { t, locale } = useT(); const { parts } = useHashRoute(); const sub = parts[2];
  const [service, setService] = useState<ServiceFull | null>(null); const [err, setErr] = useState<unknown>(null); const [n, setN] = useState(0);
  useEffect(() => {
    if (!id) { setService(null); return; }
    let alive = true; setErr(null);
    get<ServiceFull>(`/services/${id}`).then((s) => { if (alive) setService(s); }).catch((e) => { if (alive) setErr(e); });
    return () => { alive = false; };
  }, [id, n]);
  const reload = () => setN((x) => x + 1);
  if (!id) return <div><div className="page-head"><h1>{t('services.title')}</h1></div><ServiceList /></div>;
  return <div>
    <div className="page-head">
      <Button size="sm" variant="ghost" onClick={() => navigate('/services')}>{t('services.back')}</Button>
      <h1>{service?.title ?? '…'}</h1>{service && <span className="muted small">{fmtDate(service.startsAt, locale)}</span>}
      {service && <span className="right row">
        <Button size="sm" className={sub !== 'run' ? 'primary' : ''} onClick={() => navigate(`/services/${service.id}`)}>{t('services.items')}</Button>
        <Button size="sm" className={sub === 'run' ? 'primary' : ''} onClick={() => navigate(`/services/${service.id}/run`)}>▶ {t('services.run')}</Button>
      </span>}
    </div>
    {err ? <ErrorText error={err} /> : !service ? <Spinner /> : sub === 'run' ? <ServicePilot service={service} onChanged={reload} /> : <ServiceEditor service={service} onChanged={reload} />}
  </div>;
}
