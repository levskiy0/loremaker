import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Columns, type ColumnsProps } from './ProjectColumns';
import { Inspector, type InspectorProps } from './Inspector';
import { ApiReference, type ApiProps } from './ApiReference';
import { GraphSettings, type GraphSettingsProps } from '../kit/GraphSettings';
import { showDrawer } from '../kit/Overlays';
import { EntityDrawer, type EntityDrawerProps } from './EntityDrawer';
import { SchemaDrawer, type SchemaDrawerProps } from './SchemaDrawer';
import { Collection, type CollectionProps } from './Collection';
import { Appearance, type AppearanceProps } from './Appearance';

export function showAppearance(dialog:HTMLDialogElement,props:Omit<AppearanceProps,'onClose'>) {
  showDrawer(dialog,createElement(Appearance,{...props,onClose:()=>dialog.close()}));
}

export function showCollection(dialog:HTMLDialogElement,props:Omit<CollectionProps,'onClose'>) {
  showDrawer(dialog,createElement(Collection,{...props,onClose:()=>dialog.close()}));
  dialog.className='lk-collection-dialog';
}

export function showEntity(dialog:HTMLDialogElement, props:Omit<EntityDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(EntityDrawer,{...props, onClose:()=>dialog.close()}));
}

export function showArticle(article:HTMLElement,props:Omit<EntityDrawerProps,'onClose'>) {
  const parent=article.parentElement!, scroll=parent.scrollTop;
  const container=document.createElement('div');
  container.id='wikiEditor';
  article.hidden=true;
  article.after(container);
  const root=createRoot(container);
  function dispose(){
    if(!container.parentNode)return;
    root.unmount();container.remove();article.hidden=false;
    parent.scrollTop=scroll;
  }
  flushSync(()=>root.render(createElement(EntityDrawer,{...props,wiki:true,onClose:()=>{
    dispose();
    article.querySelector<HTMLElement>('.lw-edit')?.focus({preventScroll:true});
    article.dispatchEvent(new Event('article-closed',{bubbles:true}));
  }})));
  parent.scrollTop=0;
  container.querySelector<HTMLElement>('[data-initial-focus]')?.focus({preventScroll:true});
  return dispose;
}

export function showSchema(dialog:HTMLDialogElement, props:Omit<SchemaDrawerProps,'onClose'>) {
  showDrawer(dialog, createElement(SchemaDrawer,{...props, onClose:()=>dialog.close()}));
}

export function mountGraphSettings(element:HTMLElement, props:GraphSettingsProps) {
  const root=createRoot(element);
  element.className='lk-kit lk-menu lk-graph-settings';
  root.render(createElement(GraphSettings,props));
  return ()=>root.unmount();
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
