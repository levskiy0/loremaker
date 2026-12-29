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

  const starters = {
    blank: { name:'Blank', build:() => ({}) },
    architecture: {
      name:'Architecture',
      build:() => ({
        groups:[
          group('services', 'Services', 'Service', '#96aaff'),
          group('stores', 'Data stores', 'Store', '#73cdb5')
        ],
        objects:[
          entity('booking', 'services', 'Booking API', 'Reserves a seat and returns a booking number.'),
          entity('capacity', 'services', 'Capacity service', 'Checks the remaining seats on each sailing.'),
          entity('ledger', 'stores', 'Seat ledger', 'Holds one row per seat and departure.')
        ],
        links:[link('booking', 'checks availability', 'capacity'), link('booking', 'reserves a seat', 'ledger'),
          link('capacity', 'reads', 'ledger')]
      })
    },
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
