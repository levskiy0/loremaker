import { createElement } from 'react';
import { showDrawer } from '../kit/Overlays';
import { EntityDrawer, type EntityDrawerProps } from './EntityDrawer';
import { SchemaDrawer, type SchemaDrawerProps } from './SchemaDrawer';

export function showEntity(dialog:HTMLDialogElement, props:Omit<EntityDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(EntityDrawer,{...props, onClose:()=>dialog.close()}));
}

export function showSchema(dialog:HTMLDialogElement, props:Omit<SchemaDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(SchemaDrawer,{...props, onClose:()=>dialog.close()}));
}
