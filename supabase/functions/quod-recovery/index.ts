import {dispatch} from './dispatch.js';
// The DB issues a single-use ticket with a 120-second expiry. No client JWT is accepted.
Deno.serve((request:Request)=>dispatch(request,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),fetch));
