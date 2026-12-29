import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { afterEach, test, expect } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FileText } from 'lucide-react';
import { Button, Combobox, MultiSelect } from '../../studio/kit/Controls';
import { Dialog, Drawer, Menu } from '../../studio/kit/Overlays';
import { Empty, ErrorState, Forbidden, Invalid, Legend, Loading, Offline, ReducedMotion, Relations, Stale } from '../../studio/kit/Kit.stories';

// jsdom has neither dialog top layers nor layout. Leave focus and dismissal to the kit.
Object.assign(HTMLDialogElement.prototype, {
  showModal(this:HTMLDialogElement) { this.open=true },
  close(this:HTMLDialogElement) { this.open=false }
});
Object.assign(Element.prototype, {scrollIntoView() {}});
afterEach(cleanup);

const categories = [
  ...Array.from({length:29},(_,i)=>({id:String(i),name:'Folder '+i})),
  {id:'db',name:'Databases'}
];

function CategoryPicker() {
  const [open,setOpen] = useState(false);
  const [picking,setPicking] = useState(false);
  const [category,setCategory] = useState('');
  return <>
    <Button onClick={()=>setOpen(true)}>Choose a category</Button>
    <Dialog open={open} onOpenChange={setOpen} title="Category settings">
      <Combobox<string> initialFocus label="Category" options={categories} value={category}
        open={picking} onOpenChange={setPicking} onChange={setCategory}/>
    </Dialog>
    <output>{category}</output>
  </>;
}

test('keyboard only nested picker',async()=>{
  const user = userEvent.setup();
  render(<CategoryPicker/>);
  const dialogTrigger = screen.getByRole('button',{name:'Choose a category'});
  await user.tab();
  expect(dialogTrigger).toHaveFocus();
  await user.keyboard('{Enter}');
  const dialog = screen.getByRole('dialog',{name:'Category settings'});
  const picker = screen.getByRole('combobox',{name:'Category'});
  expect(picker).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getAllByRole('option')).toHaveLength(30);
  const search = screen.getByRole('searchbox',{name:'Search Category'});
  expect(search).toHaveFocus();
  await user.keyboard('data');
  const activeOption = document.getElementById(search.getAttribute('aria-activedescendant')!);
  expect(activeOption).toHaveAccessibleName('Databases');
  await user.keyboard('{Enter}');
  await waitFor(()=>expect(picker).toHaveFocus());
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('db');
  await user.keyboard('{Enter}folder{Escape}');
  await waitFor(()=>expect(picker).toHaveFocus());
  expect(picker).toHaveTextContent('Databases');
  expect(dialog).toBeVisible();
  expect(screen.queryByRole('listbox')).toBeNull();
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(dialogTrigger);
  expect(screen.queryByRole('dialog')).toBeNull();
});

function Commands() {
  const [open,setOpen] = useState(false);
  const [menu,setMenu] = useState(false);
  const [title,setTitle] = useState('Draft');
  return <>
    <Button onClick={()=>setOpen(true)}>Edit</Button>
    <Drawer open={open} onOpenChange={setOpen} title="Document" icon={FileText}>
      <input data-initial-focus aria-label="Title" value={title} onChange={e=>setTitle(e.target.value)}/>
      <Menu label="Create" open={menu} onOpenChange={setMenu}
        commands={[{name:'From template',items:[{name:'Guide',run:()=>setTitle('Guide')}]}]}/>
    </Drawer>
  </>;
}

test('Escape moves from a submenu to its parent, then the drawer, then the opener',async()=>{
  const user = userEvent.setup();
  render(<Commands/>);
  await user.tab();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('textbox',{name:'Title'})).toHaveFocus();
  await user.tab();
  const trigger = screen.getByRole('button',{name:'Create'});
  expect(trigger).toHaveFocus();
  await user.keyboard('{ArrowDown}{ArrowRight}');
  expect(screen.getByRole('menuitem',{name:'Guide'})).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.getByRole('menuitem',{name:'From template'})).toHaveFocus();
  await user.keyboard('{Escape}');
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(screen.queryByRole('menu')).toBeNull();
  await user.keyboard('{Enter}{ArrowRight}{Enter}');
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(screen.getByRole('textbox')).toHaveValue('Guide');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button',{name:'Edit'})).toHaveFocus();
});

test('multi-select retains the other stable IDs when filtering and toggling with Enter',async()=>{
  function Selection() {
    const [ids,setIds] = useState(['0']);
    return <>
      <MultiSelect label="Categories" value={ids} options={categories} onChange={setIds}/>
      <output>{ids.join(',')}</output>
    </>;
  }
  const user = userEvent.setup();
  render(<Selection/>);
  await user.tab();
  await user.keyboard('{Enter}data{Enter}');
  expect(screen.getByRole('status')).toHaveTextContent('0,db');
  expect(screen.getByRole('option')).toHaveAttribute('aria-selected','true');
  await user.keyboard('{Enter}{Escape}');
  expect(screen.getByRole('status')).toHaveTextContent(/^0$/);
  await waitFor(()=>expect(screen.getByRole('combobox')).toHaveFocus());
});

test('an open request rejected by the caller leaves no filter for the next open',async()=>{
  const user = userEvent.setup();
  const picker = (open:boolean)=><Combobox label="Category" options={categories} value="db"
    open={open} onChange={()=>{}}/>;
  const view = render(picker(false));
  await user.tab();
  await user.keyboard('{Enter}f');
  expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded','false');
  expect(screen.queryByRole('listbox')).toBeNull();
  view.rerender(picker(true));
  const search = screen.getByRole('searchbox');
  expect(search).toHaveValue('');
  expect(document.getElementById(search.getAttribute('aria-activedescendant')!)).toHaveAccessibleName('Databases');
});

test('typing still filters the first render when the caller accepts opening',async()=>{
  const user = userEvent.setup();
  render(<CategoryPicker/>);
  await user.tab();
  await user.keyboard('{Enter}b');
  expect(screen.getByRole('searchbox')).toHaveValue('b');
  expect(screen.getByRole('option')).toHaveAccessibleName('Databases');
});

test('an initially open picker belongs to the native dialog that owns its trigger',()=>{
  render(<Dialog title="Choose category" open onOpenChange={()=>{}}>
    <Combobox label="Category" options={categories} value="db" open onChange={()=>{}}/>
  </Dialog>);
  expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('searchbox'));
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

test('an initially open menu belongs to the drawer that owns its trigger',()=>{
  render(<Drawer title="Create" icon={FileText} open onOpenChange={()=>{}}>
    <Menu label="Templates" open commands={[{name:'Guide',run:()=>{}}]}/>
  </Drawer>);
  expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('menu'));
  expect(screen.getByRole('menuitem',{name:'Guide'})).toHaveFocus();
});

test.each([
  [Empty,'status','No records'],
  [ErrorState,'alert','invalid'],
  [Loading,'status','Loading'],
  [Offline,'status','Offline'],
  [Stale,'status','Stale'],
  [Forbidden,'alert','permission']
] as const)('%s announces its state', (Story,role,text)=>{
  render(<Story/>);
  expect(screen.getByRole(role)).toHaveTextContent(text);
  if (Story===Loading) expect(screen.getByRole('progressbar')).toHaveAccessibleName('Loading records');
});

test('reduced-motion story removes transitions while retaining the switch keyboard action',async()=>{
  const user = userEvent.setup();
  render(<ReducedMotion/>);
  const toggle = screen.getByRole('switch',{name:'Show linked records'});
  expect(getComputedStyle(toggle.closest('.lk-kit')!).getPropertyValue('--lk-duration')).toBe('0ms');
  await user.tab();
  await user.keyboard(' ');
  expect(toggle).toBeChecked();
});

test('invalid date announces the field error and clears it after a valid edit',()=>{
  render(<Invalid/>);
  const date = screen.getByLabelText('Review date');
  expect(date).toBeInvalid();
  expect(date).toHaveAccessibleDescription('Choose a review date.');
  fireEvent.change(date,{target:{value:'2027-01-12'}});
  expect(date).toBeValid();
  expect(date).not.toHaveAccessibleDescription();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('edge edits preserve the relation and weight when its target changes',async()=>{
  const user = userEvent.setup();
  render(<Relations/>);
  await user.click(screen.getByRole('radio',{name:'4'}));
  await user.click(screen.getByRole('combobox',{name:'Target'}));
  await user.keyboard('database{Enter}');
  expect(screen.getByRole('combobox',{name:'Target'})).toHaveTextContent('Database');
  expect(screen.getByRole('combobox',{name:'Relation'})).toHaveTextContent('Depends on');
  expect(screen.getByRole('radio',{name:'4'})).toBeChecked();
});

test('graph legend filters the synchronized list without losing other categories',async()=>{
  const user = userEvent.setup();
  render(<Legend/>);
  expect(screen.getByRole('list',{name:'Visible records'})).toHaveTextContent('Database');
  await user.click(screen.getByRole('checkbox',{name:'Storage'}));
  const list = screen.getByRole('list',{name:'Visible records'});
  expect(list).not.toHaveTextContent('Database');
  expect(list).toHaveTextContent('API');
});

test('reopening a controlled picker starts at the current value with a fresh filter',async()=>{
  const user = userEvent.setup();
  const picker = (open:boolean,value:string)=><Combobox label="Category" options={categories}
    value={value} open={open} onChange={()=>{}}/>;
  const view = render(picker(true,'0'));
  await user.keyboard('folder');
  view.rerender(picker(false,'db'));
  view.rerender(picker(true,'db'));
  const search = screen.getByRole('searchbox');
  expect(search).toHaveValue('');
  expect(document.getElementById(search.getAttribute('aria-activedescendant')!)).toHaveAccessibleName('Databases');
});

test('externally closing a menu clears its submenu before reopening',async()=>{
  const user = userEvent.setup();
  const menu = (open:boolean)=><Menu label="Create" open={open}
    commands={[{name:'Templates',items:[{name:'Guide',run:()=>{}}]}]}/>;
  const view = render(menu(true));
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('menuitem',{name:'Guide'})).toHaveFocus();
  view.rerender(menu(false));
  view.rerender(menu(true));
  expect(screen.getByRole('menuitem',{name:'Templates'})).toHaveFocus();
});

test.each(['Enter','click'])('a picker closed by %s keeps focus on the next field during typing',async(method)=>{
  const user=userEvent.setup();
  render(<>
    <Combobox label="Category" options={categories} value="" onChange={()=>{}}/>
    <input aria-label="Minimum"/>
  </>);
  const input=screen.getByLabelText('Minimum');
  await user.click(screen.getByRole('combobox'));
  if(method==='Enter')fireEvent.keyDown(screen.getByRole('searchbox'),{key:'Enter'});
  else fireEvent.click(screen.getByRole('option',{name:'Folder 0'}));
  expect(screen.queryByRole('listbox')).toBeNull();
  input.focus();
  await user.keyboard('-0.5');
  expect(input).toHaveFocus();
  expect(input).toHaveValue('-0.5');
});
