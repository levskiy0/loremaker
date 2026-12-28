import { createElement } from 'react';
import { showDrawer } from '../kit/Overlays';
import { EntityDrawer, type EntityDrawerProps } from './EntityDrawer';

export function showEntity(dialog:HTMLDialogElement, props:Omit<EntityDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(EntityDrawer,{...props, onClose:()=>dialog.close()}));
}
