import { z } from 'zod';

const portSchema = z.number().int().min(1).max(65535);

const vendorIdSchema = z.enum(['generic-rtsp', 'onvif', 'hikvision', 'tenda', 'dahua']);

const hostSchema = z
  .string()
  .trim()
  .min(1, 'IP address or hostname is required')
  .max(255)
  .refine((val) => !/\s/.test(val), 'Hostname cannot contain whitespace')
  .refine((val) => !/[;&|`$<>]/.test(val), 'Hostname contains forbidden characters');

const rtspUrlSchema = z
  .string()
  .trim()
  .max(1024)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'rtsp:' || parsed.protocol === 'rtsps:';
      } catch {
        return false;
      }
    },
    'Stream URL must use rtsp:// or rtsps:// protocol'
  );

export const idSchema = z
  .string()
  .trim()
  .min(1, 'ID is required')
  .max(128)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid ID format');

export const createDeviceSchema = z
  .object({
    name: z.string().trim().min(1, 'Device name is required').max(120),
    vendor: vendorIdSchema,
    host: hostSchema,
    httpPort: portSchema.default(80),
    httpsPort: portSchema.default(443),
    onvifPort: portSchema.default(80),
    rtspPort: portSchema.default(554),
    useHttps: z.boolean().default(false),
    username: z.string().trim().max(128).default(''),
    password: z.string().max(256).optional(),
    manualRtspUrl: rtspUrlSchema.nullable().optional(),
    groupId: idSchema.nullable().optional(),
  })
  .strict();

export const updateDeviceSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(120).optional(),
    vendor: vendorIdSchema.optional(),
    host: hostSchema.optional(),
    httpPort: portSchema.optional(),
    httpsPort: portSchema.optional(),
    onvifPort: portSchema.optional(),
    rtspPort: portSchema.optional(),
    useHttps: z.boolean().optional(),
    username: z.string().trim().max(128).optional(),
    password: z.string().max(256).optional(),
    manualRtspUrl: rtspUrlSchema.nullable().optional(),
    groupId: idSchema.nullable().optional(),
  })
  .strict();

export const upsertChannelSchema = z
  .object({
    id: idSchema.optional(),
    deviceId: idSchema,
    channelNumber: z.number().int().min(1).max(256),
    name: z.string().trim().min(1, 'Channel name is required').max(120),
    enabled: z.boolean(),
    ptzSupported: z.boolean().optional(),
    audioSupported: z.boolean().optional(),
    mainStreamUrl: rtspUrlSchema.optional(),
    subStreamUrl: rtspUrlSchema.optional(),
  })
  .strict();

export const createGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'Group name is required').max(100),
    location: z.string().trim().max(160).optional(),
    description: z.string().trim().max(400).optional(),
  })
  .strict();

export const updateGroupSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(100).optional(),
    location: z.string().trim().max(160).optional(),
    description: z.string().trim().max(400).optional(),
  })
  .strict();

export const eventLimitSchema = z.number().int().min(1).max(500).optional();

export const updateSettingsSchema = z
  .object({
    maxConcurrentStreams: z.number().int().min(1).max(64).optional(),
    reconnectIntervalSec: z.number().int().min(2).max(300).optional(),
    connectionTimeoutMs: z.number().int().min(1000).max(30000).optional(),
    defaultStreamProfile: z.enum(['main', 'sub']).optional(),
    recordingsDir: z.string().trim().min(1).max(512).optional(),
    snapshotsDir: z.string().trim().min(1).max(512).optional(),
    desktopNotifications: z.boolean().optional(),
    demoMode: z.boolean().optional(),
  })
  .strict();
