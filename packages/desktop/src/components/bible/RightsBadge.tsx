import React from 'react';
import { Badge } from '../ui.js';
import { useT } from '../../i18n/index.js';
import type { EditionInfo } from './types.js';

/** Badge de droits de projection : texte + symbole, jamais la couleur seule. */
export function RightsBadge({ edition }: { edition: EditionInfo }) {
  const { t } = useT();
  if (edition.projectionAllowed === false || edition.status === 'blocked') return <Badge kind="err">⛔ {t('bible.rights.forbidden')}</Badge>;
  if (edition.projectionAllowed === 'unknown') return <Badge kind="warn">? {t('bible.rights.unknown')}</Badge>;
  return <Badge kind="ok">✔ {t('bible.rights.ok')}</Badge>;
}

/** Badge de statut d'installation. */
export function StatusBadge({ edition }: { edition: EditionInfo }) {
  const { t } = useT();
  const kind = edition.status === 'installed' ? 'ok' : edition.status === 'to_verify' ? 'warn' : edition.status === 'blocked' ? 'err' : '';
  return <span className="row" style={{ gap: 4 }}>
    <Badge kind={kind}>{t(`bible.edition.${edition.status}`)}</Badge>
    {edition.isDemo && <Badge kind="sim">{t('bible.edition.demo')}</Badge>}
  </span>;
}

/** Ligne d'attribution et de droits affichée sous le texte (obligation d'attribution des éditeurs). */
export function AttributionLine({ edition }: { edition: EditionInfo }) {
  const { t } = useT();
  return <div className="row wrap small" style={{ gap: 8 }}>
    <RightsBadge edition={edition} />
    <span className="muted">{edition.attribution || `${edition.title}${edition.license ? ` — ${edition.license}` : ''}`}</span>
    <span className="dim">{edition.verifiedAt ? t('bible.rights.verifiedAt', { date: edition.verifiedAt.slice(0, 10) }) : t('bible.rights.notVerified')}</span>
  </div>;
}
