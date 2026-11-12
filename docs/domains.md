# Domains

Everything runs under `lurasoftwaresolutions.com`, whose DNS is at GoDaddy. The
bare domain is the company's own and Campus OS does not use it.

| Address | What it is | App | Setting |
|---|---|---|---|
| `campus-os.lurasoftwaresolutions.com` | Marketing site | `apps/www` | `WWW_ORIGIN` |
| `campus-erp.lurasoftwaresolutions.com` | School ERP console | `apps/console` | `CONSOLE_ORIGIN`, `MUX_CORS_ORIGIN` |
| `campus-admin.lurasoftwaresolutions.com` | The platform team's console: the same build, its own sign-in | `apps/console` | `VITE_PLATFORM_HOSTS` (defaults to this name) |
| `campus-learn.lurasoftwaresolutions.com` | Learn | `apps/learn` | `LEARN_ORIGIN`, `MARKETPLACE_ORIGIN`, `learn_domain` |
| `campus-transport.lurasoftwaresolutions.com` | Redirects to `campus-erp` `/transport` | none of its own | set at the load balancer |
| `campus-seller.lurasoftwaresolutions.com` | Seller portal | `apps/vendor` | `VENDOR_ORIGIN` |
| `campus-careers.lurasoftwaresolutions.com` | Careers | `apps/careers` | `CAREERS_ORIGIN` |
| `campus-market.lurasoftwaresolutions.com` | School shopping | `apps/market` | `MARKET_ORIGIN` |
| `campus-api.lurasoftwaresolutions.com` | School API | `services/api` | `api_domain` |
| `api.campus-learn.lurasoftwaresolutions.com` | Learn API | `services/api` | follows `learn_domain` |
| `<school>.campus-sites.lurasoftwaresolutions.com` | Each school's public site | `apps/sites` | `NEXT_PUBLIC_SITE_DOMAINS` |

Transport is a part of the console, not a separate app, so its address is a redirect.

`campus-admin` is the console too, served by the same nginx block. The build reads
the hostname: there the platform team gets a sign-in with no school field, and
on `campus-erp` the platform code is turned away with this address. In
development the team's door is `http://admin.localhost:5173`.

School sites sit one level down, on `campus-sites`, because a school chooses its
own slug. Directly under the company domain, a school could take a name like
`support` or `billing` on the company's own address.

## Before an address goes live

1. Add its record at GoDaddy, pointing at the load balancer.
2. Issue its certificate. School sites need a wildcard for `*.campus-sites.lurasoftwaresolutions.com`.
3. Add it to Firebase's authorised domains, for every site with a sign-in.
4. Set its setting from the table.

The pilot (`infra/pilot`, `deploy/pilot`, docs/deployment.md) serves every
address above from one server, with nginx routing by host name. `infra/production`
only hosts the API, the Learn API and Learn today.
