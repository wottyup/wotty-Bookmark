import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { mountFloatingDrawer } from '../src/components/FloatingDrawer';
import { DRAWER_FACTORY_KEY, type DrawerRuntime } from '../src/lib/floating-drawer';

export default defineUnlistedScript(() => {
  (globalThis as DrawerRuntime)[DRAWER_FACTORY_KEY] = mountFloatingDrawer;
});
