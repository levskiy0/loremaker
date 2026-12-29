import { useId, useLayoutEffect, useRef } from 'react';
import { Boxes, Database, File, Globe, KeyRound, Plus, Server, Ticket } from 'lucide-react';

function Architecture() {
  return <>
    <path d="M46 60H75M115 60H137V27H152M137 60V93H152" stroke="#889dcc" strokeWidth="1.6" fill="none"/>
    <circle cx="137" cy="60" r="3" fill="#a8bcf5"/>
    <g fill="#27324c" stroke="#809ff6">
      <rect x="12" y="43" width="34" height="34" rx="8"/>
      <rect x="75" y="40" width="40" height="40" rx="9" fill="#384b8d" stroke="#a3bcff"/>
      <rect x="152" y="10" width="34" height="34" rx="8" fill="#41345d" stroke="#bb98f1"/>
      <rect x="152" y="76" width="34" height="34" rx="8" fill="#193d40" stroke="#71d9c2"/>
    </g>
    <Globe x="19" y="50" size={20} color="#a2c3ff"/>
    <Boxes x="83" y="48" size={24} color="#e3eaff"/>
    <Server x="160" y="18" size={18} color="#d7b2ff"/>
    <Database x="159" y="83" size={20} color="#96e6d5"/>
    <g fill="#ced8f1" fontSize="10" textAnchor="middle">
      <text x="29" y="91">Web</text><text x="95" y="94">API</text>
    </g>
  </>;
}

function Schema() {
  return <>
    <path d="M83 79H101V54H117" stroke="#9fc9e7" strokeWidth="1.6" fill="none"/>
    {['orders','users'].map((name,i)=>{
      const color = i ? '#7adfc0' : '#8bbaff';
      return <g key={name} transform={i?'translate(117 16)':'translate(11 23)'}>
        <rect width="72" height={i?52:72} rx="6" fill="#212837" stroke={color}/>
        <path d="M0 26V6Q0 0 6 0H66Q72 0 72 6V26Z" fill={color}/>
        <text x="9" y="17" fontSize="13" fontWeight="650" fill="#121a26">{name}</text>
        <KeyRound x="8" y="33" size={11} color="#f7bf78"/>
        <text x="24" y="42" fontSize="11.5" fill="#f4f7fd">id</text>
        {!i&&<><path d="M1 48H71" stroke="#394459"/>
          <circle cx="13" cy="59" r="3" fill={color}/>
          <text x="23" y="63" fill="#e2e9f8" fontSize="11">user_id</text></>}
        <circle cx={i?0:72} cy={i?38:56} r="3.2" fill={color}/>
      </g>;
    })}
  </>;
}

function Process() {
  return <>
    <g fill="none" strokeWidth="1.6" stroke="#95a4b7" strokeLinejoin="round">
      <path d="M43 60H69L64 55M69 60L64 65"/>
      <path d="M94 37V25H136L131 20M136 25L131 30" stroke="#71d8b7"/>
      <path d="M94 83V95H136L131 90M136 95L131 100" stroke="#ef9684"/>
    </g>
    <rect x="5" y="46" width="39" height="28" rx="13" fill="#293954" stroke="#8bbaff"/>
    <path d="M94 35L120 60L94 85L68 60Z" fill="#634326" stroke="#f1b467" strokeWidth="1.5" strokeLinejoin="round"/>
    <rect x="138" y="12" width="55" height="26" rx="6" fill="#1c4a40" stroke="#71d8b7"/>
    <rect x="138" y="82" width="55" height="26" rx="6" fill="#57363d" stroke="#ef9684"/>
    <g textAnchor="middle" fill="#e3eaff" fontSize="11" fontWeight="550">
      <text x="24" y="64">Proof</text>
      <text x="94" y="63" fill="#ffdc9f" fontSize="10">Ready?</text>
      <text x="165" y="29" fill="#acf4d6">Print</text>
      <text x="165" y="99" fill="#ffb5ac">Revise</text>
    </g>
  </>;
}

function Story() {
  const clip = useId();
  return <>
    <g stroke="#ae98cd" strokeWidth="1.4" fill="none">
      <path d="M27 24L80 56L148 34L178 83M80 56L126 96M80 56L30 94"/>
      <path d="M30 94L126 96M27 24L148 34" strokeDasharray="3 5" opacity=".55"/>
    </g>
    <circle cx="27" cy="24" r="6" fill="#ac93f2"/>
    <circle cx="178" cy="83" r="5" fill="#86d2ca"/>
    <circle cx="126" cy="96" r="13" fill="#493426" stroke="#efa858"/>
    <Ticket x="118" y="88" color="#ffc783" size={16}/>
    {[[80,56,24,0,1],[148,34,17,1,0],[30,94,13,1,1]].map(([x,y,r,column,row],i)=>
      <g key={i}>
        <circle cx={x} cy={y} r={r+2} fill="#131722" stroke={i===2?'#85d3c7':'#ceb2ff'} strokeWidth="1.6"/>
        <clipPath id={clip+i}><circle cx={x} cy={y} r={r}/></clipPath>
        <image href={i===1?'sea.png':'../sketches/atlas.png'} clipPath={'url(#'+clip+i+')'}
          width={r*8} height={i===1?r*8:r*4} x={x-r-column*r*2} y={y-r-row*r*2}/>
      </g>)}
    <g fill="#e1d4fa" fontSize="10" textAnchor="middle"><text x="80" y="95">Tess</text><text x="148" y="66">Ori</text></g>
  </>;
}

function Cover({image}:{image:Blob}) {
  const ref=useRef<HTMLImageElement>(null);
  useLayoutEffect(()=>{
    const url=URL.createObjectURL(image);
    ref.current!.src=url;
    return ()=>URL.revokeObjectURL(url);
  },[image]);
  return <img ref={ref} alt="" loading="lazy" draggable={false}/>;
}

function Company() {
  return <>
    <g fill="#212837" stroke="#3b465e">
      <rect x="12" y="12" width="82" height="40" rx="7"/><rect x="104" y="12" width="84" height="40" rx="7"/>
      <rect x="12" y="62" width="112" height="46" rx="7"/><rect x="134" y="62" width="54" height="46" rx="7"/>
    </g>
    <g fontSize="9" fill="#aab4c9"><text x="21" y="26">To pay</text><text x="113" y="26">Salaries</text></g>
    <g fontSize="14" fontWeight="650" fill="#f4f7fd"><text x="21" y="43">1 200</text><text x="113" y="43">14 300</text></g>
    <g fill="#7d8ff2">{[14,20,11,27,33].map((height,i)=><rect key={i} x={24+i*19} y={101-height} width="11" height={height} rx="2.5" fill={i===4?'#a9b7ff':undefined}/>)}</g>
    <g fill="none" stroke="#71d9c2" strokeWidth="1.6" strokeLinecap="round"><path d="M144 77l3 3 5-6M144 94l3 3 5-6"/><path d="M160 78h18M160 95h13" stroke="#aab4c9"/></g>
  </>;
}

export function Preview({kind, starter=false, image}:{kind?:string, starter?:boolean, image?:Blob}) {
  const Drawing = kind==='architecture'||kind==='software'?Architecture:kind==='database'?Schema:
    kind==='process'?Process:kind==='story'||kind==='game'?Story:kind==='company'?Company:null;
  return <span className={'lh-preview '+(starter&&kind==='blank'?'lh-blank':'')} aria-hidden="true">
    {image?<Cover image={image}/>:Drawing?<svg viewBox="0 0 200 120" className="lh-art"><Drawing/></svg>:
      starter?<Plus size={36} strokeWidth={1.6}/>:<File size={24} strokeWidth={1.5}/>}
  </span>;
}
