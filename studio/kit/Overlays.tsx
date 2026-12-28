import { type ReactNode, type SubmitEventHandler } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';
import { Button } from './Controls';

type DrawerProps = {
  title:string, icon:LucideIcon, onClose:()=>void, onSubmit?:SubmitEventHandler<HTMLFormElement>,
  action?:string, error?:string, disabled?:boolean, children:ReactNode
};

export function Drawer({ title, icon:Icon, onClose, onSubmit, action, error, disabled, children }:DrawerProps) {
  return <form className="lk-kit lk-drawer" onSubmit={event=>{
    event.preventDefault();
    onSubmit?.(event);
  }}>
    <header>
      <Icon size={17}/>
      <h2 id="dialogTitle">{title}</h2>
      <Button variant="icon" aria-label="Close" onClick={onClose}><X size={18}/></Button>
    </header>
    <div className="lk-body">{children}</div>
    {error && <div role="alert" className="lk-warning">{error}</div>}
    {action && <footer>
      <Button onClick={onClose}>Cancel</Button>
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
