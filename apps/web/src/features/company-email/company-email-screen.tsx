'use client';

import { type ReactNode, useState } from 'react';

import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Panel,
  Radio,
  RadioGroup,
  Section,
  Select,
  useToast,
} from '@munaxa/ui';
import { useRouter } from 'next/navigation';

import type { CompanyMailMethodValue, CompanyMailView } from '@edms/contracts';

import { useTranslate } from '../../app/providers';
import { useDates } from '../../lib/dates';
import { AdminScreen } from '../admin-shared';
import {
  disconnectCompanyEmail,
  saveCompanyEmail,
  startCompanyEmailSignIn,
  testCompanyEmail,
} from './actions';

type Security = 'STARTTLS' | 'TLS';

const PORT_FOR: Readonly<Record<Security, 587 | 465>> = { STARTTLS: 587, TLS: 465 };

interface FormState {
  enabled: boolean;
  method: CompanyMailMethodValue;
  host: string;
  security: Security;
  username: string;
  password: string;
  fromName: string;
  fromAddress: string;
  replyTo: string;
  fallbackToMunaxa: boolean;
}

function initialState(view: CompanyMailView): FormState {
  const saved = view.settings;
  return {
    enabled: saved?.enabled ?? false,
    method: saved?.method ?? 'SMTP',
    host: saved?.host ?? '',
    security: saved?.security ?? 'STARTTLS',
    username: saved?.username ?? '',
    password: '',
    fromName: saved?.fromName ?? '',
    fromAddress: saved?.fromAddress ?? '',
    replyTo: saved?.replyTo ?? '',
    fallbackToMunaxa: saved?.fallbackToMunaxa ?? true,
  };
}

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/**
 * Settings > Company email (20 Dec 2026, owner decision).
 *
 * One form, saved as a whole: the API checks the server (signs in to it) before it stores anything,
 * so a half-saved configuration cannot exist. The password field always starts empty; the API only
 * says whether one is saved, and an empty field on save keeps it.
 *
 * Microsoft and Google are a sign-in, not a form: the button leaves for the provider's own page and
 * comes back to `/admin/company-email/connected`, which finishes it and returns here.
 */
export function CompanyEmailScreen({
  view,
  justConnected,
}: {
  view: CompanyMailView;
  justConnected: string | null;
}): ReactNode {
  const translate = useTranslate();
  const toast = useToast();
  const router = useRouter();
  const dates = useDates();
  const [form, setForm] = useState<FormState>(() => initialState(view));
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; reason: string | null } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const anyAvailable = view.available.smtp || view.available.microsoft || view.available.google;
  const saved = view.settings;
  const isOAuth = form.method !== 'SMTP';
  const connectedAccount =
    saved !== null && saved.method === form.method ? saved.connectedAccount : null;
  const sameSmtpServer =
    saved !== null &&
    saved.method === 'SMTP' &&
    saved.host === orNull(form.host)?.toLowerCase() &&
    saved.port === PORT_FOR[form.security] &&
    saved.username === orNull(form.username);
  const munaxaAddress = view.munaxaFromAddress ?? '';

  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((current) => ({ ...current, [key]: value }));
    setTestResult(null);
  };

  const body = (): Record<string, unknown> => ({
    enabled: form.enabled,
    method: form.method,
    host: isOAuth ? null : orNull(form.host),
    port: isOAuth ? null : PORT_FOR[form.security],
    security: isOAuth ? null : form.security,
    username: isOAuth ? null : orNull(form.username),
    ...(isOAuth || form.password === '' ? {} : { password: form.password }),
    fromName: form.fromName,
    fromAddress: isOAuth ? connectedAccount : orNull(form.fromAddress),
    replyTo: orNull(form.replyTo),
    fallbackToMunaxa: form.fallbackToMunaxa,
  });

  const save = (): void => {
    setSaving(true);
    void saveCompanyEmail(body()).then((result) => {
      setSaving(false);
      if (result.ok) {
        toast.success(translate('admin.companyEmail.saved'));
        setForm((current) => ({ ...current, password: '' }));
        router.refresh();
        return;
      }
      toast.error(result.detail ?? translate(`error.${result.code}`));
    });
  };

  const sendTest = (): void => {
    setTesting(true);
    setTestResult(null);
    void testCompanyEmail({ ...body(), enabled: true, to: testTo }).then((result) => {
      setTesting(false);
      if (result.ok) {
        setTestResult({ ok: result.value.ok, reason: result.value.failureReason });
        return;
      }
      setTestResult({ ok: false, reason: result.detail ?? translate(`error.${result.code}`) });
    });
  };

  const signIn = (method: 'MICROSOFT' | 'GOOGLE'): void => {
    setSigningIn(true);
    void startCompanyEmailSignIn({ method }).then((result) => {
      if (result.ok) {
        // The provider's own sign-in page. The API built this address; nothing here edits it.
        window.location.assign(result.value.url);
        return;
      }
      setSigningIn(false);
      toast.error(result.detail ?? translate(`error.${result.code}`));
    });
  };

  const disconnect = (): void => {
    setDisconnecting(true);
    void disconnectCompanyEmail().then((result) => {
      setDisconnecting(false);
      setConfirmingDisconnect(false);
      if (result.ok) {
        toast.success(translate('admin.companyEmail.disconnected'));
        setForm((current) => ({ ...current, enabled: false }));
        router.refresh();
        return;
      }
      toast.error(result.detail ?? translate(`error.${result.code}`));
    });
  };

  if (!anyAvailable) {
    return (
      <AdminScreen
        titleKey="admin.companyEmail.title"
        descriptionKey="admin.companyEmail.description"
      >
        <Alert tone="info" live="status">
          {translate('admin.companyEmail.notAvailable')}
        </Alert>
      </AdminScreen>
    );
  }

  const methods: readonly {
    readonly value: CompanyMailMethodValue;
    readonly label: string;
    readonly available: boolean;
  }[] = [
    { value: 'SMTP', label: translate('admin.companyEmail.smtp'), available: view.available.smtp },
    {
      value: 'MICROSOFT',
      label: translate('admin.companyEmail.microsoft'),
      available: view.available.microsoft,
    },
    {
      value: 'GOOGLE',
      label: translate('admin.companyEmail.google'),
      available: view.available.google,
    },
  ];

  return (
    <AdminScreen
      titleKey="admin.companyEmail.title"
      descriptionKey="admin.companyEmail.description"
    >
      {justConnected === null ? null : (
        <Alert tone="success" live="status">
          {translate('admin.companyEmail.connected', { account: justConnected })}
        </Alert>
      )}
      <StatusAlerts view={view} />

      <Section title={translate('admin.companyEmail.sendFrom')}>
        <Panel>
          <RadioGroup label={translate('admin.companyEmail.sendFrom')}>
            <Radio
              name="company-email-from"
              checked={!form.enabled}
              onChange={() => {
                set('enabled', false);
              }}
              label={
                <span className="flex flex-col">
                  <span>{translate('admin.companyEmail.fromMunaxa')}</span>
                  <span className="text-sm text-muted-foreground">
                    {translate('admin.companyEmail.fromMunaxaHint', { address: munaxaAddress })}
                  </span>
                </span>
              }
            />
            <Radio
              name="company-email-from"
              checked={form.enabled}
              onChange={() => {
                set('enabled', true);
              }}
              label={
                <span className="flex flex-col">
                  <span>{translate('admin.companyEmail.fromOwn')}</span>
                  <span className="text-sm text-muted-foreground">
                    {translate('admin.companyEmail.fromOwnHint')}
                  </span>
                </span>
              }
            />
          </RadioGroup>
        </Panel>
      </Section>

      {!form.enabled ? null : (
        <Section title={translate('admin.companyEmail.how')}>
          <Panel>
            <div className="flex flex-col gap-4">
              <RadioGroup label={translate('admin.companyEmail.how')}>
                {methods.map((method) => (
                  <Radio
                    key={method.value}
                    name="company-email-method"
                    checked={form.method === method.value}
                    disabled={!method.available}
                    onChange={() => {
                      set('method', method.value);
                    }}
                    label={
                      method.available
                        ? method.label
                        : `${method.label} (${translate('admin.companyEmail.unavailable')})`
                    }
                  />
                ))}
              </RadioGroup>

              {isOAuth ? (
                <OAuthBlock
                  method={form.method === 'GOOGLE' ? 'GOOGLE' : 'MICROSOFT'}
                  account={connectedAccount}
                  busy={signingIn}
                  onSignIn={signIn}
                  onDisconnect={() => {
                    setConfirmingDisconnect(true);
                  }}
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    label={translate('admin.companyEmail.host')}
                    htmlFor="company-email-host"
                    hint={translate('admin.companyEmail.hostHint')}
                    required
                  >
                    <Input
                      id="company-email-host"
                      value={form.host}
                      autoComplete="off"
                      maxLength={253}
                      onChange={(event) => {
                        set('host', event.currentTarget.value);
                      }}
                    />
                  </Field>
                  <Field
                    label={translate('admin.companyEmail.security')}
                    htmlFor="company-email-security"
                  >
                    <Select
                      id="company-email-security"
                      value={form.security}
                      onChange={(event) => {
                        set('security', event.currentTarget.value === 'TLS' ? 'TLS' : 'STARTTLS');
                      }}
                    >
                      <option value="STARTTLS">
                        {translate('admin.companyEmail.securityStarttls')}
                      </option>
                      <option value="TLS">{translate('admin.companyEmail.securityTls')}</option>
                    </Select>
                  </Field>
                  <Field
                    label={translate('admin.companyEmail.username')}
                    htmlFor="company-email-username"
                    required
                  >
                    <Input
                      id="company-email-username"
                      value={form.username}
                      autoComplete="off"
                      maxLength={254}
                      onChange={(event) => {
                        set('username', event.currentTarget.value);
                      }}
                    />
                  </Field>
                  <Field
                    label={translate('admin.companyEmail.password')}
                    htmlFor="company-email-password"
                    hint={
                      saved?.secretUnreadable === true
                        ? translate('admin.companyEmail.passwordUnreadable')
                        : saved?.secretSaved === true &&
                            saved.secretSetAt !== null &&
                            sameSmtpServer
                          ? translate('admin.companyEmail.passwordSaved', {
                              date: dates.date(saved.secretSetAt),
                            })
                          : translate('admin.companyEmail.passwordHint')
                    }
                  >
                    <Input
                      id="company-email-password"
                      type="password"
                      value={form.password}
                      autoComplete="new-password"
                      maxLength={1024}
                      onChange={(event) => {
                        set('password', event.currentTarget.value);
                      }}
                    />
                  </Field>
                  <Field
                    label={translate('admin.companyEmail.senderAddress')}
                    htmlFor="company-email-from-address"
                    required
                  >
                    <Input
                      id="company-email-from-address"
                      type="email"
                      value={form.fromAddress}
                      maxLength={254}
                      onChange={(event) => {
                        set('fromAddress', event.currentTarget.value);
                      }}
                    />
                  </Field>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <Field
                  label={translate('admin.companyEmail.senderName')}
                  htmlFor="company-email-from-name"
                  required
                >
                  <Input
                    id="company-email-from-name"
                    value={form.fromName}
                    maxLength={80}
                    onChange={(event) => {
                      set('fromName', event.currentTarget.value);
                    }}
                  />
                </Field>
                <Field
                  label={translate('admin.companyEmail.replyTo')}
                  htmlFor="company-email-reply-to"
                >
                  <Input
                    id="company-email-reply-to"
                    type="email"
                    value={form.replyTo}
                    maxLength={254}
                    onChange={(event) => {
                      set('replyTo', event.currentTarget.value);
                    }}
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-1">
                <Checkbox
                  checked={form.fallbackToMunaxa}
                  onChange={(event) => {
                    set('fallbackToMunaxa', event.currentTarget.checked);
                  }}
                  label={translate('admin.companyEmail.fallback')}
                />
                <p className="text-sm text-muted-foreground">
                  {translate('admin.companyEmail.fallbackHint', { address: munaxaAddress })}
                </p>
              </div>
            </div>
          </Panel>
        </Section>
      )}

      {!form.enabled ? null : (
        <Section title={translate('admin.companyEmail.test')}>
          <Panel>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label={translate('admin.companyEmail.testTo')} htmlFor="company-email-test">
                  <Input
                    id="company-email-test"
                    type="email"
                    value={testTo}
                    maxLength={254}
                    onChange={(event) => {
                      setTestTo(event.currentTarget.value);
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  disabled={testing || testTo.trim() === ''}
                  onClick={sendTest}
                >
                  {translate(
                    testing ? 'admin.companyEmail.testSending' : 'admin.companyEmail.testSend',
                  )}
                </Button>
              </div>
              {testResult === null ? null : testResult.ok ? (
                <Alert tone="success" live="status">
                  {translate('admin.companyEmail.testOk')}
                </Alert>
              ) : (
                <Alert tone="danger" live="alert">
                  {translate('admin.companyEmail.testFailed', {
                    reason: (testResult.reason ?? '').slice(0, 300),
                  })}
                </Alert>
              )}
            </div>
          </Panel>
        </Section>
      )}

      {!form.enabled ? null : (
        <Section title={translate('admin.companyEmail.spamTitle')}>
          <Panel>
            <ul className="flex list-disc flex-col gap-1 ps-5 text-sm">
              <li>{translate('admin.companyEmail.spamSpf')}</li>
              <li>{translate('admin.companyEmail.spamDkim')}</li>
              <li>{translate('admin.companyEmail.spamDmarc')}</li>
              <li>{translate('admin.companyEmail.spamSender')}</li>
            </ul>
          </Panel>
        </Section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={saving} onClick={save}>
          {translate(saving ? 'admin.actions.saving' : 'admin.actions.save')}
        </Button>
        {form.enabled ? (
          <span className="text-sm text-muted-foreground">
            {translate('admin.companyEmail.saveHint')}
          </span>
        ) : null}
      </div>

      {!confirmingDisconnect ? null : (
        <Dialog
          open
          onClose={() => {
            if (!disconnecting) {
              setConfirmingDisconnect(false);
            }
          }}
          title={translate('admin.companyEmail.disconnectConfirm')}
          description={translate('admin.companyEmail.disconnectConfirmHint')}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={disconnecting}
                onClick={() => {
                  setConfirmingDisconnect(false);
                }}
              >
                {translate('admin.actions.cancel')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={disconnecting}
                onClick={disconnect}
              >
                {translate('admin.companyEmail.disconnect')}
              </Button>
            </>
          }
        />
      )}
    </AdminScreen>
  );
}

function OAuthBlock({
  method,
  account,
  busy,
  onSignIn,
  onDisconnect,
}: {
  method: 'MICROSOFT' | 'GOOGLE';
  account: string | null;
  busy: boolean;
  onSignIn: (method: 'MICROSOFT' | 'GOOGLE') => void;
  onDisconnect: () => void;
}): ReactNode {
  const translate = useTranslate();
  const provider = translate(
    method === 'GOOGLE' ? 'admin.companyEmail.google' : 'admin.companyEmail.microsoft',
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {translate('admin.companyEmail.oauthNote', { provider })}
      </p>
      <p className="text-sm" data-testid="company-email-account">
        {account === null
          ? translate('admin.companyEmail.notConnected')
          : translate('admin.companyEmail.connectedAs', { account })}
      </p>
      <p className="text-sm text-muted-foreground">
        {translate('admin.companyEmail.senderAddressFixed')}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant={account === null ? 'default' : 'outline'}
          disabled={busy}
          onClick={() => {
            onSignIn(method);
          }}
        >
          {translate(
            method === 'GOOGLE'
              ? 'admin.companyEmail.signInGoogle'
              : 'admin.companyEmail.signInMicrosoft',
          )}
        </Button>
        {account === null ? null : (
          <Button type="button" variant="outline" onClick={onDisconnect}>
            {translate('admin.companyEmail.disconnect')}
          </Button>
        )}
      </div>
    </div>
  );
}

function StatusAlerts({ view }: { view: CompanyMailView }): ReactNode {
  const translate = useTranslate();
  const dates = useDates();
  const status = view.status;
  if (view.settings === null || !view.settings.enabled || status === null) {
    return null;
  }
  const paused = status.pausedUntil !== null && new Date(status.pausedUntil).getTime() > Date.now();
  return (
    <>
      {paused && status.pausedUntil !== null ? (
        <Alert tone="danger" live="status">
          {translate('admin.companyEmail.statusPaused', {
            date: dates.dateTime(status.pausedUntil),
          })}
        </Alert>
      ) : null}
      {status.consecutiveFailures > 0 && status.lastFailureAt !== null ? (
        <Alert tone="warning" live="status">
          {translate('admin.companyEmail.statusFailing', {
            count: status.consecutiveFailures,
            date: dates.dateTime(status.lastFailureAt),
            reason: (status.lastFailureReason ?? '').slice(0, 300),
          })}
        </Alert>
      ) : null}
      {status.lastFallbackAt !== null && status.consecutiveFailures > 0 ? (
        <Alert tone="info" live="status">
          {translate('admin.companyEmail.statusFallback', {
            date: dates.dateTime(status.lastFallbackAt),
          })}
        </Alert>
      ) : null}
      {status.consecutiveFailures === 0 && status.lastSuccessAt !== null ? (
        <Alert tone="success" live="status">
          {translate('admin.companyEmail.statusOk', {
            date: dates.dateTime(status.lastSuccessAt),
          })}
        </Alert>
      ) : null}
    </>
  );
}
