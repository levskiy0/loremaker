// Keep tool popovers alongside the left rail, inside the visible canvas.
function placeToolPopup(source,popup){
  const area=$('viewport').getBoundingClientRect(),button=source.getBoundingClientRect();
  const clamp=(value,max)=>Math.max(6,Math.min(value,max-6))+'px';
  popup.style.left=clamp($('tools').getBoundingClientRect().right-area.left+10,area.width-popup.offsetWidth);
  popup.style.top=clamp(button.top-area.top+(button.height-popup.offsetHeight)/2,area.height-popup.offsetHeight);
}

// The menu owns focus and action targets. The graph owns gestures and projection.
function mountBoard({viewport,listen,selected,place,view,objects,groups,category}){
  const popup=$('boardMenu'),create=$('create'),nodeActions=$('nodeActions');
  let trigger=null;

  function close(restore=false){
    if(!trigger)return;
    const prior=trigger;
    trigger=null;
    popup.hidden=true;
    if(prior.hasAttribute('aria-expanded'))prior.setAttribute('aria-expanded','false');
    if(restore)prior.focus({preventScroll:true});
  }
  function open(source,x,y,anchor=source,automatic=false){
    close();
    if(!$('drawer').hidden&&getComputedStyle($('drawer')).position==='absolute')$('close').click();
    trigger=source;
    const i=anchor.dataset.entity;
    const entity=objects[i],group=groups[anchor.dataset.type];
    const title=entity?.name??group?.name??'Create';
    const bounds=viewport.getBoundingClientRect();
    const fromTool=source===create||source===nodeActions;
    // An explicit canvas click is exact. Toolbar, keyboard and child actions need free space.
    const anchorX=x,anchorY=y;
    const exact=automatic||entity||group?null:place(x,y);
    const location=isCategory=>exact??place(anchorX,anchorY,true,isCategory);
    const actions=entity?[
      ['eye','View',()=>view(+i)],
      ['pencil','Edit',()=>editObject(+i)],
      ['plus','Add child',()=>editObject(null,entity.group,{parent:entity.id,location:location(false)})],
      ['circles-relation','Add relation',()=>editObject(+i,null,{relation:true}),objects.length<2]
    ]:[
      ...(groups.length?[['circle-dot','Create entity',()=>editObject(null,group?.id??category(),{location:location(false)})]]:[]),
      ['layers-intersect-2',group?'Add subcategory':'Create category',()=>addGroup(group?.id??'',location(true))]
    ];
    popup.setAttribute('aria-label',title);
    popup.innerHTML='<div class="menu-title" aria-hidden="true">'+esc(title)+'</div>';
    actions.forEach(([glyph,label,run,disabled],index)=>{
      if(index===2)popup.insertAdjacentHTML('beforeend','<hr role="separator">');
      const el=document.createElement('button');
      el.type='button';
      el.setAttribute('role','menuitem');
      el.tabIndex=-1;
      el.innerHTML=icon(glyph)+label;
      if(disabled){
        el.disabled=true;
        el.title='Create a second entity to add a relation';
      }
      el.onclick=()=>{close(true);run()};
      popup.append(el);
    });
    popup.hidden=false;
    if(fromTool){
      source.setAttribute('aria-expanded','true');
      placeToolPopup(source,popup);
    }else{
      const clamp=(value,max)=>Math.max(6,Math.min(value,max-6))+'px';
      popup.style.left=clamp(x,bounds.width-popup.offsetWidth);
      popup.style.top=clamp(y,bounds.height-popup.offsetHeight);
    }
    popup.querySelector('button').focus({preventScroll:true});
  }

  function invoke(source){
    const anchor=source===nodeActions?selected():source===create?viewport:source;
    const rect=anchor.getBoundingClientRect(),b=viewport.getBoundingClientRect();
    if(trigger===source)return close(true);
    open(source,rect.left-b.left+rect.width/2,rect.top-b.top+rect.height/2,anchor,true);
  }
  $('emptyAction').onclick=()=>{
    const location=place(viewport.clientWidth/2,viewport.clientHeight/2);
    if(groups.length)editObject(null,category(),{location});
    else addGroup('',location);
  };
  create.onclick=()=>invoke(create);
  nodeActions.onclick=()=>invoke(nodeActions);
  viewport.addEventListener('contextmenu',e=>e.preventDefault());
  viewport.addEventListener('keydown',e=>{
    if(!(e.shiftKey&&e.key==='F10')&&e.key!=='ContextMenu')return;
    e.preventDefault();
    invoke(e.target.closest('.node,.heading')||viewport);
  });
  popup.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();close(true);return}
    if(e.key==='Tab'){close(true);return}
    const items=[...popup.querySelectorAll('button:enabled')];
    const active=items.indexOf(document.activeElement);
    const next={ArrowDown:active+1,ArrowUp:active-1,Home:0,End:items.length-1}[e.key];
    if(next===undefined)return;
    e.preventDefault();
    items[(next+items.length)%items.length].focus();
  };
  function outside(e){
    if(!trigger||popup.contains(e.target))return;
    if((trigger===create||trigger===nodeActions)&&trigger.contains(e.target))return;
    close();
  }
  listen(document,'pointerdown',outside);
  listen(document,'focusin',outside);
  listen($('tools'),'scroll',()=>{if(trigger===create||trigger===nodeActions)close()});
  listen(window,'blur',()=>close());
  listen(window,'resize',()=>close(true));
  return {close,invoke,open};
}
