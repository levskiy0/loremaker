import type {Ref} from '../host';

export type Style={renderer?:string,children?:string,zoomDetail?:string};
export type Column={key:string,label:string,type:string,origin?:string};
export type Rule=Style & {category:string,columns?:Column[]};
export type View={mode:string,layout:string,rules?:Rule[],filter?:unknown,groupBy?:string,overrides?:unknown,widgets?:unknown[]};
export type Placement=Style & {id:string,ref:Ref,asset?:{collection:string,id:string},parentPlacement?:string,collapsed?:boolean,x?:number,y?:number};
export type CategoryHint=Style & {id:string};
export const graphView:View={mode:'graph',layout:'force'};

// Keys are data, never component names, markup, styles or expressions.
export const renderers={
  circle:'Circle',avatar:'Avatar',icon:'Icon',glyph:'Glyph',card:'Card',table:'Table',frame:'Frame',
  cluster:'Cluster',service:'Service card',host:'Host',container:'Container',step:'Step',decision:'Decision',
  start:'Start',end:'End',screen:'Screen',control:'Control',requirement:'Requirement',widget:'Widget'
};
export const childModes={nodes:'Separate nodes',rows:'Rows',list:'List',collapsed:'Collapsed'};
export const zoomLevels={auto:'Automatic',compact:'Compact',detailed:'Detailed'};
export type Renderer=keyof typeof renderers;
export type Origin='placement'|'view'|'category'|'default';
export type Setting<T extends string>={name:T,origin:Origin,reason?:string};

export function incompatible(name:Renderer,view:View){
  if(name==='widget'&&view.mode!=='dashboard')return 'Widgets require a dashboard view.';
  if(name==='cluster'&&!view.groupBy)return 'Clusters require a grouping.';
}
export function ruleFor(view:View,category?:CategoryHint){
  return category&&view.rules?.find(rule=>rule.category===category.id);
}
function setting<T extends string>(key:keyof Style,choices:Record<T,string>,fallback:T,
  placement:Placement,view:View,category?:CategoryHint):Setting<T>{
  const rule=ruleFor(view,category);
  const origin=placement[key]?'placement':rule?.[key]?'view':category?.[key]?'category':'default';
  const selected=placement[key]||rule?.[key]||category?.[key]||fallback;
  return typeof selected==='string'&&Object.hasOwn(choices,selected)?
    {name:selected as T,origin}:{name:fallback,origin,reason:'This '+(key==='zoomDetail'?'zoom detail':key)+' is unavailable.'};
}
export function resolveRenderer(placement:Placement,view:View,category?:CategoryHint):Setting<Renderer>{
  const result=setting('renderer',renderers,'circle',placement,view,category);
  const reason=incompatible(result.name,view);
  return reason?{name:'circle',origin:result.origin,reason}:result;
}
export function resolveAppearance(placement:Placement,view:View,category?:CategoryHint){
  const renderer=resolveRenderer(placement,view,category);
  const children=setting<keyof typeof childModes>('children',childModes,renderer.name==='table'?'rows':'nodes',placement,view,category);
  if(renderer.reason)children.name='list';
  return {renderer,children,zoomDetail:setting<keyof typeof zoomLevels>('zoomDetail',zoomLevels,'auto',placement,view,category)};
}
export type Appearance=ReturnType<typeof resolveAppearance>;
