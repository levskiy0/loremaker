// Each project gets its own records. Relationships and ownership use v1 entity IDs.
const Starters = (() => {
  const group = (id, name, single, color) => ({ id, name, single, color, parent:'' });
  const entity = (id, group, name, description, parent) => ({
    id, group, name, description, tags:'', art:'', history:'', ...(parent ? { parent } : {})
  });
  const link = (from, verb, to) => ({ from, verb, to, weight:'3' });

  const columnField = (key,name,type,initial) => ({
    group:'columns', key, name, kind:'Property', type, initial, unit:'', min:'', max:'',
    options:'', ref:'', cost:'', needs:'', rank:'', description:''
  });

  function storyCast() {
    const profiles=[
      {owner:'tess',role:'Retired conductor',dateOfBirth:'1864-09-14',charisma:'8',perception:'5',
        motivation:'Trade places with her brother at Platform Zero.',
        secret:'The brass ticket bore her name. She scratched it out and wrote his.'},
      {owner:'ori',role:'Station keeper',dateOfBirth:'1876-02-29',charisma:'4',perception:'9',
        motivation:'Keep Tess off the midnight train.',
        secret:'The last entry in Ori’s log reads “I promised her brother I’d stop her.”'}
    ];
    const attributes=[
      ['role','Role','text'],['dateOfBirth','Date of birth','date'],
      ['charisma','Charisma','integer'],['perception','Perception','integer'],
      ['motivation','Motivation','text'],['secret','Secret','text']
    ];
    return {
      fields:attributes.map(([key,name,editor])=>({
        ...columnField(key,name,editor==='integer'?'число':'текст',''),group:'characters',
        ...(editor==='integer'?{min:'1',max:'10'}:{})
      })),
      values:profiles.flatMap(({owner,...data})=>Object.entries(data).map(([key,value])=>({owner,key,value}))),
      views:[
        {id:'all',owner:'',name:'All entities',source:'category',group:'',
          columns:[{key:'name',label:'Name',type:'text'},{key:'description',label:'Description',type:'text'}]},
        {id:'cast',owner:'',name:'Cast',source:'category',group:'characters',
          columns:[{key:'name',label:'Name',type:'text'},
            ...attributes.map(([key,label,type])=>({key:'attr:characters/'+key,label,type}))]}
      ]
    };
  }

  function architecture() {
    const param=(name,location,type,description,required=true)=>({name,in:location,type,required,description});
    const bookingId=param('bookingId','path','string','Booking number returned by POST /bookings.');
    const confirmed={bookingId:'bk_204',sailingId:'sl_82',seatId:'12A',status:'confirmed'};
    const schema=(properties)=>({type:'object',required:Object.keys(properties),properties});
    const string={type:'string'};
    const booking=schema({bookingId:string,sailingId:string,seatId:string,status:{type:'string',enum:['confirmed','cancelled']}});
    const available=schema({sailingId:string,seats:{type:'array',items:string},available:{type:'integer',minimum:0}});
    const problem=schema({code:string,message:string});
    const unauthorized={title:'Unauthorized',body:{code:'UNAUTHORIZED',message:'Provide a valid access token.'}};
    const missing={title:'Not found',body:{code:'BOOKING_NOT_FOUND',message:'No booking matches bk_204.'}};
    const conflict={title:'Conflict',body:{code:'SEAT_TAKEN',message:'Seat 12A is no longer available. Choose another seat.'}};
    const methods=[
      {
        id:'availability',name:'Check availability',description:'List open seats on a sailing. Availability can change before checkout.',
        httpMethod:'GET',route:'/sailings/{sailingId}/availability',authorization:'Bearer · bookings:read',
        parameters:[param('sailingId','path','string','Sailing identifier, for example sl_82.'),
          param('deck','query','integer','Limit results to one deck. Omit to search all decks.',false)],
        responses:{200:{title:'OK',schema:available,body:{sailingId:'sl_82',seats:['12A','12B'],available:2}},401:unauthorized,
          404:{title:'Not found',body:{code:'SAILING_NOT_FOUND',message:'No sailing matches sl_82.'}}}
      },
      {
        id:'create-booking',name:'Create booking',description:'Reserve one seat for the signed-in passenger. Reuse the same key when retrying an identical request.',
        httpMethod:'POST',route:'/bookings',authorization:'Bearer · bookings:write',
        parameters:[param('Idempotency-Key','header','string','Unique per booking attempt. Repeat the key to retrieve the original result.'),
          param('sailingId','body','string','Sailing to book.'),param('seatId','body','string','Seat from the availability response.')],
        requestBody:{sailingId:'sl_82',seatId:'12A'},
        responses:{201:{title:'Created',headers:{Location:'/bookings/bk_204'},body:confirmed,schema:booking},
          400:{title:'Bad request',body:{code:'MISSING_FIELD',message:'seatId is required.'}},401:unauthorized,409:conflict}
      },
      {
        id:'read-booking',name:'Get booking',description:'Look up the passenger’s booking and current seat assignment.',
        httpMethod:'GET',route:'/bookings/{bookingId}',authorization:'Bearer · bookings:read',
        parameters:[bookingId],responses:{200:{title:'OK',body:confirmed,schema:booking},401:unauthorized,404:missing}
      },
      {
        id:'cancel-booking',name:'Cancel booking',description:'Release the seat before boarding. Repeating a successful cancellation also returns 204.',
        httpMethod:'DELETE',route:'/bookings/{bookingId}',authorization:'Bearer · bookings:write',
        parameters:[bookingId],responses:{204:{title:'No content'},401:unauthorized,404:missing,
          409:{title:'Conflict',body:{code:'BOARDING_STARTED',message:'Cancellation closed when boarding began.'}}}
      }
    ];
    for(const method of methods){
      for(const [code,response] of Object.entries(method.responses))if(+code>=400)response.schema=problem;
    }
    const fields=Object.entries({httpMethod:'HTTP method',route:'Route',authorization:'Authorization',
      parameters:'Parameters',requestBody:'Request body',responses:'Responses'}).map(([key,name])=>({
        ...columnField(key,name,'текст',''),group:'methods',
        ...(key==='httpMethod'?{type:'вариант',options:'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'}:{})
      }));
    return {
      groups:[
        group('services','Services','Service','#96aaff'),
        group('stores','Data stores','Store','#73cdb5'),
        group('methods','API methods','API method','#7bc5f6')
      ],
      objects:[
        entity('booking','services','Booking API','Check availability, reserve a seat and manage a passenger’s booking.'),
        entity('capacity','services','Capacity service','Checks the remaining seats on each sailing.'),
        entity('ledger','stores','Seat ledger','Holds one row per seat and departure.'),
        ...methods.map(m=>entity(m.id,'methods',m.name,m.description,'booking'))
      ],
      fields,
      values:methods.flatMap(({id,name,description,...data})=>Object.entries(data).map(([key,value])=>({
        owner:id,key,value:typeof value==='string'?value:JSON.stringify(value,null,2)
      }))),
      links:[link('booking','checks availability','capacity'),link('booking','reserves a seat','ledger'),
        link('capacity','reads','ledger'),link('availability','queries','capacity'),
        link('create-booking','rechecks','capacity'),link('create-booking','reserves','ledger'),
        link('read-booking','reads','ledger'),link('cancel-booking','releases','ledger')]
    };
  }
  const starters = {
    blank: { name:'Blank', build:() => ({}) },
    architecture: { name:'Architecture', build:architecture },
    database: {
      name:'Database',
      build:() => ({
        groups:[
          group('tables', 'Tables', 'Table', '#77c8ef'),
          group('columns', 'Columns', 'Column', '#80d6ad')
        ],
        objects:[
          entity('users', 'tables', 'users', 'One row per customer.'),
          entity('orders', 'tables', 'orders', 'Purchases made by customers.'),
          entity('users-id', 'columns', 'users.id', 'Primary key.', 'users'),
          entity('orders-id', 'columns', 'orders.id', 'Primary key.', 'orders'),
          entity('orders-user', 'columns', 'orders.user_id', 'Customer who placed the order.', 'orders')
        ],
        fields:[
          columnField('sqlType','SQL type','текст','BIGINT'),
          columnField('primaryKey','Primary key','да/нет','нет'),
          columnField('nullable','Nullable','да/нет','нет'),
          columnField('defaultValue','Default','текст','')
        ],
        values:['users-id','orders-id'].map(owner=>({owner,key:'primaryKey',value:'да'})),
        links:[link('orders-user', 'foreign key', 'users-id')]
      })
    },
    process: {
      name:'Process',
      build:() => ({
        groups:[
          group('steps', 'Steps', 'Step', '#88cebe'),
          group('decisions', 'Decisions', 'Decision', '#efb467')
        ],
        objects:[
          entity('review', 'decisions', 'Ready to print?', 'Check image resolution and page margins.'),
          entity('proof', 'steps', 'Receive proof', 'Record the edition and the page count.'),
          entity('print', 'steps', 'Send to press', 'Attach the approved proof.'),
          entity('revise', 'steps', 'Request revisions', 'Return the marked proof to the designer.')
        ],
        links:[link('review', 'yes', 'print'), link('review', 'no', 'revise'), link('proof', 'check', 'review')]
      })
    },
    story: {
      name:'Story',
      build:() => ({
        groups:[
          group('characters', 'Characters', 'Character', '#bea6f7'),
          group('places', 'Places', 'Place', '#70cabb'),
          group('items', 'Items', 'Item', '#f0b071')
        ],
        objects:[
          entity('tess', 'characters', 'Tess', 'A retired conductor looking for the train that took her brother.'),
          entity('ori', 'characters', 'Ori', 'A station keeper who remembers every departure except the last.'),
          entity('depot', 'places', 'North Depot', 'The clocks have stood still for seventeen years.'),
          entity('platform', 'places', 'Platform Zero', 'A hidden stop that appears for one minute at midnight.'),
          entity('ticket', 'items', 'Brass ticket', 'Stamping the ticket makes the next stop appear.')
        ],
        ...storyCast(),
        links:[link('tess', 'seeks help from', 'ori'), link('tess', 'carries', 'ticket'),
          link('ori', 'guards', 'depot'), link('ticket', 'reveals', 'platform')]
      })
    }
  };

  const list = Object.entries(starters).map(([id, { name }]) => ({ id, name }));
  function create(title, starter = 'blank') {
    if (typeof title !== 'string' || !title.trim()) throw Error('Enter a project name.');
    if (!Object.hasOwn(starters, starter)) throw Error('Unknown starter.');
    return {
      title:title.trim(), groups:[], objects:[], fields:[], values:[], links:[],
      games:[], quests:[], scenes:[], choices:[], ...starters[starter].build()
    };
  }
  return { list, create };
})();
if (typeof module !== 'undefined') module.exports = Starters;
if (typeof window !== 'undefined') window.Starters = Starters;
