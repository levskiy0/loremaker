// Signs people reach for first. Every other bundled icon can be a mark too.
export const marks=['star','crown','key-round','skull','heart','shield','flag','gem','flame','eye','bell'];
const colors:Record<string,string>={skull:'#ff8079',flame:'#ff9f66',heart:'#ff8fb4',shield:'#86bdf5',gem:'#79d6d0',eye:'#c0aaf8',flag:'#8fd694'};
export const markColor=(id:string)=>colors[id]??'#f5c65d';
