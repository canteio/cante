# @canteio/supabase

Postgres store for [Cante](https://github.com/canteio/cante), for apps that run on more than one
server. Works with Supabase, Neon and plain Postgres. Run the files in `sql/` in order, then:

```ts
import { postgresStore } from "@canteio/supabase";
const store = postgresStore(pool); // a pg Pool with a server-only connection string
```

MIT
