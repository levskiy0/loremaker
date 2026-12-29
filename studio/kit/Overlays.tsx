import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type SubmitEventHandler } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ArrowLeft, X, type LucideIcon } from 'lucide-react';
import { Button } from './Controls';
export { Menu, TooltipButton, Toast, type Command } from './Patterns';

export type DrawerProps = {
  dirty?:boolean,
  title:string, icon:LucideIcon, onClose:()=>void, onBack?:()=>void, onSubmit?:SubmitEventHandler<HTMLFormElement>,
  action?:string, error?:ReactNode, disabled?:boolean, children:ReactNode
};

// Existing editor drawers live in the host's dialog. Controlled studio drawers
// own their top layer and return focus when the caller changes open to false.
export function Drawer(props:DrawerProps | (Omit<DrawerProps,'onClose'> & OpenProps)) {
  if (!('open' in props)) return <DrawerForm {...props}/>;
  if (!props.open) return null;
  const close = ()=>props.onOpenChange(false);
  return <Modal label={props.title} sheet onClose={props.onBack ?? close}>
    <DrawerForm {...props} onClose={close}/>
  </Modal>;
}

function DrawerForm({ title, icon:Icon, onClose, onBack, onSubmit, action, error, disabled, children, dirty }:DrawerProps) {
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(()=>{
    const dialog = form.current?.closest('dialog');
    if (!dialog || !onBack) return;
    const back = (event:Event)=>{event.preventDefault();onBack()};
    dialog.addEventListener('cancel',back);
    return ()=>dialog.removeEventListener('cancel',back);
  },[onBack]);
  return <form ref={form} className="lk-kit lk-drawer" data-draft={dirty||undefined} onSubmit={event=>{
    event.preventDefault();
    onSubmit?.(event);
  }}>
    <header>
      {onBack ? <Button variant="icon" aria-label="Back" onClick={onBack}><ArrowLeft size={17}/></Button> : <Icon size={17}/>}
      <h2 id="dialogTitle">{title}</h2>
      <Button variant="icon" aria-label="Close" onClick={onClose}><X size={18}/></Button>
    </header>
    <div className="lk-body">{children}</div>
    {error && <div role="alert" className="lk-warning">{error}</div>}
    {action && <footer>
      <Button onClick={onBack ?? onClose}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={disabled}>{action}</Button>
    </footer>}
  </form>;
}

// Reuse the host's modal focus scope, keyboard guards and watcher lifecycle.
export function showDrawer(dialog:HTMLDialogElement, children:ReactNode) {
  const container = document.createElement('div');
  dialog.className = 'lk-sheet';
  dialog.replaceChildren(container);
  const root = createRoot(container);
  flushSync(()=>root.render(children));
  function dispose() {
    // A queued close event may belong to the previous dialog, already replaced.
    if (dialog.open && dialog.contains(container)) return;
    dialog.removeEventListener('close',dispose);
    root.unmount();
  }
  dialog.addEventListener('close', dispose);
  if (!dialog.open) dialog.showModal();
  container.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
}

// A schema editor can own several nested portals. Suspend their native
// modal layers in reverse order, retaining form state and dirty guards.
// Reopen in the original order so the innermost caller owns focus.
const Stack=createContext<{dialogs:Set<HTMLDialogElement>,paused:boolean}|null>(null);
export function ModalStack({paused,children}:{paused:boolean,children:ReactNode}){
  const stack=useRef({dialogs:new Set<HTMLDialogElement>(),paused}).current;
  const focus=useRef<Element|null>(null);
  useLayoutEffect(()=>{
    stack.paused=paused;
    if(paused){
      focus.current=document.activeElement;
      for(const dialog of [...stack.dialogs].reverse())dialog.close();
    }else{
      for(const dialog of stack.dialogs)if(!dialog.open)dialog.showModal();
      if(focus.current instanceof HTMLElement&&focus.current.isConnected)focus.current.focus({preventScroll:true});
      focus.current=null;
    }
  },[paused,stack]);
  return <Stack.Provider value={stack}>{children}</Stack.Provider>;
}

// Mount inside the caller's React tree when no editor host owns the dialog.
export function Modal({label,sheet,onClose,children}:{
  label:string, sheet?:boolean, onClose:()=>void, children:ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const stack=useContext(Stack);
  useLayoutEffect(()=>{
    const dialog = ref.current!;
    const trigger = document.activeElement;
    stack?.dialogs.add(dialog);
    if(!stack?.paused){
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    }
    return ()=>{
      stack?.dialogs.delete(dialog);
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected &&
          (document.activeElement===document.body || dialog.contains(document.activeElement))) {
        trigger.focus({preventScroll:true});
      }
    };
  },[stack]);
  return <dialog aria-label={label} ref={ref} className={sheet?'lk-sheet':'lk-kit lk-modal'}
    onKeyDown={event=>{
      // Nested Radix popovers consume Escape before it reaches their owner.
      if (event.key!=='Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}
    onCancel={event=>{
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}>{children}</dialog>;
}

type OpenProps = {open:boolean, onOpenChange:(open:boolean)=>void};
export function Dialog({title,open,onOpenChange,children}:OpenProps & {
  title:string, children:ReactNode
}) {
  if (!open) return null;
  const close = ()=>onOpenChange(false);
  return <Modal label={title} onClose={close}>
    <div className="lk-dialog">
      <header>
        <h2>{title}</h2>
        <Button variant="icon" aria-label="Close" onClick={close}><X size={18}/></Button>
      </header>
      {children}
    </div>
  </Modal>;
}

export function Confirmation({title,action,onCancel,onConfirm,children}:{
  title:string, action:string, onCancel:()=>void, onConfirm:()=>void, children:ReactNode
}) {
  return <Modal label={title} onClose={onCancel}>
    <div className="lk-confirm"><h2>{title}</h2>{children}</div>
    <footer>
      <Button data-initial-focus onClick={onCancel}>Cancel</Button>
      <Button variant="primary" onClick={onConfirm}>{action}</Button>
    </footer>
  </Modal>;
}
