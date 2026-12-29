import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../kit/Controls';
import { Confirmation, type DrawerProps } from '../kit/Overlays';
import './wiki.css';

// Leave the tree usable, but never replace an unfinished draft with a second
// article. Replay the requested navigation only after an explicit discard.
export function WikiForm({icon:Icon,action,disabled,error,children,onSubmit,onClose,dirty}:DrawerProps) {
  const form=useRef<HTMLFormElement>(null);
  const [leaving,leave]=useState<{target?:HTMLElement}>();
  function cancel(){if(dirty)leave({});else onClose()}
  useLayoutEffect(()=>{
    function navigate(e:MouseEvent){
      if(!(e.target instanceof Element)||e.target.closest('#wikiEditor,dialog,.lk-menu'))return;
      const target=e.target.closest<HTMLElement>('#tree [data-index],#matches button,#goHome,#network,#wikiMode,#projectButton,#questsMode,#skillsMode');
      if(!target)return;
      if(!dirty)return onClose();
      e.preventDefault();
      e.stopPropagation();
      leave({target});
    }
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||document.querySelector('dialog[open]')||e.target instanceof Element&&e.target.closest('.lk-menu'))return;
      if(e.key==='Escape' && form.current?.contains(e.target as Node)){e.preventDefault();cancel()}
    }
    document.addEventListener('click',navigate,true);
    document.addEventListener('keydown',key);
    return ()=>{
      document.removeEventListener('click',navigate,true);
      document.removeEventListener('keydown',key);
    };
  });
  return <form className="lk-kit lw-form" aria-label="Edit article" data-draft={dirty||undefined}
    ref={form} onSubmit={e=>{e.preventDefault();onSubmit?.(e)}}>
    <div className="lw-top">
      <div className="lw-toolbar">
        <Icon size={16}/><strong>Edit article</strong>
        <Button onClick={cancel}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={disabled}>{action}</Button>
      </div>
      {error && <div className="lk-warning" role="alert">{error}</div>}
    </div>
    {children}
    {leaving && <Confirmation title="Discard article changes?" action="Discard" onCancel={()=>leave(undefined)}
      onConfirm={()=>{const target=leaving.target;onClose();target?.click()}}>
      <p>Unsaved changes to this article will be lost.</p>
    </Confirmation>}
  </form>;
}
