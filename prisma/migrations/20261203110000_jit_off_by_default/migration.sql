-- Docs creates an account on first sign-in only when its administrator asked for that
-- (munaxa-identity ADR-0011, review R-4 of ADR-0010, owner decision 30 Nov 2026).
--
-- ## Why
--
-- One customer is now one Munaxa organisation, whichever products it uses: School joins the same
-- organisation as Docs and Work. Anyone who can add people to that organisation (School's server
-- inviting staff, Work's administrator) would, with just-in-time accounts on, also give them a
-- Docs account with the provider's default roles. The column defaulted to on, so every identity
-- provider had it on whether its administrator chose it or not.
--
-- ## What
--
-- Off by default, and off for every provider that exists: a person signs in to Docs once a Docs
-- administrator has added them (users page), and the first Munaxa sign-in links that account by its
-- checked address. An administrator who wants every member of the organisation in Docs turns it
-- back on for their provider (`PUT /identity-provider`, `jitProvisioning: true`). No real customer
-- data exists yet (owner, 26 Nov 2026), so nothing is lost: accounts already made stay.

ALTER TABLE "identity_provider" ALTER COLUMN "jit_provisioning" SET DEFAULT false;
UPDATE "identity_provider" SET "jit_provisioning" = false WHERE "jit_provisioning" = true;
