export const IPC_CHANNELS = {
  APP_GET_VERSION: 'nds:app:getVersion',
  APP_GET_DASHBOARD_SUMMARY: 'nds:app:getDashboardSummary',

  VENDORS_LIST: 'nds:vendors:list',

  DEVICES_LIST: 'nds:devices:list',
  DEVICES_GET: 'nds:devices:get',
  DEVICES_CREATE: 'nds:devices:create',
  DEVICES_UPDATE: 'nds:devices:update',
  DEVICES_DELETE: 'nds:devices:delete',
  DEVICES_TEST_CONNECTION: 'nds:devices:testConnection',
  DEVICES_TEST_DRAFT_CONNECTION: 'nds:devices:testDraftConnection',
  DEVICES_UPSERT_CHANNEL: 'nds:devices:upsertChannel',
  DEVICES_DELETE_CHANNEL: 'nds:devices:deleteChannel',

  GROUPS_LIST: 'nds:groups:list',
  GROUPS_CREATE: 'nds:groups:create',
  GROUPS_UPDATE: 'nds:groups:update',
  GROUPS_DELETE: 'nds:groups:delete',

  EVENTS_LIST: 'nds:events:list',
  EVENTS_ACKNOWLEDGE: 'nds:events:acknowledge',

  RECORDINGS_LIST: 'nds:recordings:list',

  SETTINGS_GET: 'nds:settings:get',
  SETTINGS_UPDATE: 'nds:settings:update',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export const ALLOWED_IPC_CHANNELS = new Set<string>(Object.values(IPC_CHANNELS));
