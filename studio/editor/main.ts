import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Inspector, type InspectorProps } from './Inspector';
import { showDrawer } from '../kit/Overlays';
import { EntityDrawer, type EntityDrawerProps } from './EntityDrawer';
import { SchemaDrawer, type SchemaDrawerProps } from './SchemaDrawer';

export function showEntity(dialog:HTMLDialogElement, props:Omit<EntityDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(EntityDrawer,{...props, onClose:()=>dialog.close()}));
}

export function showSchema(dialog:HTMLDialogElement, props:Omit<SchemaDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(SchemaDrawer,{...props, onClose:()=>dialog.close()}));
}

export function mountInspector(element:HTMLElement) {
  const root = createRoot(element);
  return {
    render(props:InspectorProps) { root.render(createElement(Inspector,props)); },
    dispose() { root.unmount(); }
  };
}
