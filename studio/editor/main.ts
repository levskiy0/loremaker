import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Columns, type ColumnsProps } from './ProjectColumns';
import { Inspector, type InspectorProps } from './Inspector';
import { ApiReference, type ApiProps } from './ApiReference';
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

export { applyColumn, columnData } from './columns';
export function mountApi(element:HTMLElement,data:ApiProps) {
  const root=createRoot(element);
  root.render(createElement(ApiReference,data));
  return ()=>root.unmount();
}
export function mountColumns(element:HTMLElement) {
  const root = createRoot(element);
  return {
    render(data:ColumnsProps) {root.render(createElement(Columns,{key:data.id,data}))},
    dispose() {root.unmount()}
  };
}

// Native host shortcuts can run before a focused cell's React blur handler.
export function commitCell(input:HTMLInputElement) {
  flushSync(()=>input.blur());
}
