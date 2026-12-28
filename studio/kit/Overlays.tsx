import { useLayoutEffect, useRef, type ReactNode, type SubmitEventHandler } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ArrowLeft, X, type LucideIcon } from 'lucide-react';
import { Button } from './Controls';

type DrawerProps = {
  title:string, icon:LucideIcon, onClose:()=>void, onBack?:()=>void, onSubmit?:SubmitEventHandler<HTMLFormElement>,
  action?:string, error?:ReactNode, disabled?:boolean, children:ReactNode
};

export function Drawer({ title, icon:Icon, onClose, onBack, onSubmit, action, error, disabled, children }:DrawerProps) {
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(()=>{
    const dialog = form.current?.closest('dialog');
    if (!dialog || !onBack) return;
    const back = (event:Event)=>{event.preventDefault();onBack()};
    dialog.addEventListener('cancel',back);
    return ()=>dialog.removeEventListener('cancel',back);
  },[onBack]);
  return <form ref={form} className="lk-kit lk-drawer" onSubmit={event=>{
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
