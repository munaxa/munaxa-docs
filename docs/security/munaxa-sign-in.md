# Munaxa sign-in only

Owner decision, 26 Nov 2026: there are no real users yet, so people sign in to Docs with their
Munaxa account (Munaxa Identity, its ADR-0008), not with a Docs password.

## Rules

- **Organisations with Munaxa sign-in on** (`feature.federation` true, the `sso.federation`
  licence, an enabled identity provider): a Docs password is refused after it is verified, with
  `FEDERATED_SIGN_IN_REQUIRED` (401), audited as `LOGIN_FAILED` with that reason. The web form
  says "Your organisation signs in with Munaxa".
- **Organisations without it** keep passwords, so turning it on is what retires them and nobody is
  locked out before.
- **`PASSWORD_SIGN_IN`** (API and web): `disabled` (production default), `emergency` (also lets a
  `TENANT_ADMIN` with a confirmed Docs authenticator use their password and code, audited `LOGIN_SUCCEEDED` with `method: PASSWORD_EMERGENCY`),
  or `enabled` (default elsewhere). The web `/login` sends people to **Sign in with Munaxa**
  unless it is `enabled`; the password form is one link away (`/login?password=1`).
- **Only a checked address finds an account.** A federated sign-in links an existing Docs user, or
  creates one (JIT), only when the id token says `email_verified: true`. Munaxa Identity sends
  that only for an address shown to belong to the person (munaxa-identity#34). Otherwise only an
  account already bound to that subject signs in (`EMAIL_NOT_VERIFIED`).
- **Docs decides who is in Docs.** Just-in-time accounts are off unless a Docs administrator turns
  them on for the provider (`jitProvisioning`, default `false`; migration
  `20261203110000_jit_off_by_default` turned it off everywhere). One customer is one Munaxa
  organisation across Docs, Work and School (munaxa-identity ADR-0011), so being a member of the
  organisation is not enough: a Docs administrator adds the person on the users page, and their
  first Munaxa sign-in links that account by its checked address (`NO_ACCOUNT_AND_JIT_OFF`
  otherwise).
- **Two-step is the person's choice** (Munaxa Identity ADR-0014, owner decision of 1 Dec 2026).
  Identity asks for the second factor at every sign-in once the person has turned it on; Docs does
  not ask for one on top, for administrators either. (Until then `TENANT_ADMIN`,
  `DOCUMENT_CONTROLLER` and `AUDITOR` were refused without one, `MFA_NOT_SATISFIED`.)

`emergency` is for an Identity outage: switch it on, sign in, switch it off. It is still two
factors, so each tenant administrator who may need it enrols a Docs authenticator (profile, two-step
verification) beforehand; an administrator without one is refused like everyone else.

## Munaxa sign-in by configuration (1 Dec 2026)

Owner, 1 Dec 2026: Docs signs in like Work and School, with nothing to type on the Docs page. A
deployment names the tenants that sign in through Munaxa Identity:

| Variable | Example |
| --- | --- |
| `MUNAXA_SIGN_IN_ISSUER` | `https://id.test.munaxa.com` (Identity's issuer, exactly as in `iss`) |
| `MUNAXA_SIGN_IN_TENANTS` | `munaxa-internal=docs-munaxa-group` (`tenant-slug=client-id`, `,` between) |
| `MUNAXA_SIGN_IN_CLIENT_SECRETS` | `docs-munaxa-group=<secret>` (from the secret store; the value Identity holds) |

- **One click.** When exactly one tenant is configured (or the deployment has one tenant),
  `GET /api/v1/auth/federation/options` says `organisation: optional` and `/login/company` shows a
  single *Sign in with Munaxa* button: no address and no organisation. Identity asks for the
  address and password in Docs' colours (its client id starts with `docs-`). With several
  configured tenants the address-and-organisation form stays.
- **The deployment's client, not the tenant's record.** For a configured tenant the issuer, client
  and secret come from configuration; the `feature.federation` setting and the `sso.federation`
  plan feature do not switch it off (it is the product's own sign-in), but a cancelled tenant still
  cannot sign in. The secret is never stored: the tenant's provider row is created on the first
  sign-in (JIT off, no mappings) or pointed at the configured client, with its secret column
  emptied. JIT and role mappings stay the tenant's own choice on that row. Pointing a row at Munaxa
  from another issuer or client cuts the links made through it (people link again by their checked
  address) and is audited as `IDENTITY_PROVIDER_CHANGED` (`by: MUNAXA_SIGN_IN_CONFIGURATION`).
- **Rate limited.** `GET /auth/federation` and `POST /auth/federation/callback` share the
  `auth.federation` rule: 30 per 5 minutes per IP, refused rather than unlimited if Redis fails.
- **Binding.** The configured client must be bound to one Identity organisation (the platform
  refuses `*` for it), which is what keeps one organisation's people out of another tenant.
- **Passwords.** A configured tenant counts as "Munaxa sign-in on", so `PASSWORD_SIGN_IN` decides:
  `disabled` refuses Docs passwords, `emergency` still admits a tenant administrator with their
  Docs second factor (the break-glass path), `enabled` keeps them.
- **The callback names the tenant.** `POST /auth/federation/callback` returns `tenant` (its slug),
  which the web client keeps for refresh and sign-out.
- Every check above (checked address, administrators' second factor, Docs decides who is in Docs)
  applies unchanged.
