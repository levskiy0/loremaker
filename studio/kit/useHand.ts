import {useRef,useState} from 'react';

// What a hand holds. A whole drag can fit between two frames, and the button is
// let go before anything was drawn. So the last place is known at once, and the
// picture follows it when it can.
export function useHand<T>(initial:T|(()=>T)){
  const [shown,show]=useState(initial),now=useRef(shown);
  const put=(value:T)=>{now.current=value;show(()=>value)};
  return [shown,put,now] as const;
}
