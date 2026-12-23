import type { VendorId, VendorMetadata } from '../../shared/contracts';
import type { IVendorAdapter } from './types';
import { GenericRtspAdapter } from './generic-rtsp-adapter';
import { OnvifAdapter } from './onvif-adapter';
import { HikvisionAdapter } from './hikvision-adapter';
import { TendaAdapter } from './tenda-adapter';

export class VendorAdapterRegistry {
  private readonly adapters = new Map<VendorId, IVendorAdapter>();

  register(adapter: IVendorAdapter): void {
    this.adapters.set(adapter.metadata.id, adapter);
  }

  get(vendorId: VendorId): IVendorAdapter {
    const adapter = this.adapters.get(vendorId);
    if (!adapter) {
      throw new Error(`No vendor adapter registered for "${vendorId}"`);
    }
    return adapter;
  }

  has(vendorId: VendorId): boolean {
    return this.adapters.has(vendorId);
  }

  listMetadata(): VendorMetadata[] {
    return Array.from(this.adapters.values()).map((a) => ({
      ...a.metadata,
      capabilities: { ...a.metadata.capabilities },
    }));
  }

  static createDefault(): VendorAdapterRegistry {
    const registry = new VendorAdapterRegistry();
    registry.register(new OnvifAdapter());
    registry.register(new HikvisionAdapter());
    registry.register(new TendaAdapter());
    registry.register(new GenericRtspAdapter());
    return registry;
  }
}
