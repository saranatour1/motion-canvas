import { ConvexError } from 'convex/values';
import { env } from '../_generated/server';

/** The address invites come from, on email-bro.428.lol unless `EMAIL_FROM` says otherwise. */
export const emailFrom = () => env.EMAIL_FROM ?? 'invites@email-bro.428.lol';

export const emailReady = () =>
  Boolean(env.EMAIL_ACCOUNT_ID && env.EMAIL_TOKEN);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(email: string) {
  const trimmed = email.trim().toLowerCase();
  return trimmed.length <= 254 && EMAIL.test(trimmed) ? trimmed : null;
}

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    char =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

export interface Invite {
  to: string;
  from: string;
  org: string;
  role: string;
  link: string;
}

export function inviteEmail({ to, from, org, role, link }: Invite) {
  const subject = `${from} invited you to ${org} on Motion Canvas`;
  const text = `${from} invited you to join ${org} on Motion Canvas as ${role}.\n\nJoin: ${link}\n\nIf you didn't expect this, you can ignore this email.`;
  const html = `<div style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#171717">
<p style="font-size:16px;margin:0 0 12px"><strong>${escape(from)}</strong> invited you to join <strong>${escape(org)}</strong> on Motion Canvas as ${escape(role)}.</p>
<p style="margin:0 0 20px;color:#525252">You'll edit and watch the organization's videos together, and see each other's cursors live.</p>
<a href="${escape(link)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">Join ${escape(org)}</a>
<p style="margin:20px 0 0;font-size:12px;color:#737373">If you didn't expect this, you can ignore this email.</p>
</div>`;
  return { to, subject, text, html };
}

/** Sends an email through Cloudflare Email Sending's REST API. */
export async function sendEmail(message: ReturnType<typeof inviteEmail>) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.EMAIL_ACCOUNT_ID}/email/sending/send`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.EMAIL_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...message,
        from: { address: emailFrom(), name: 'Motion Canvas' },
      }),
    },
  );
  if (response.ok) return;
  const body = await response.text();
  const code = errorCode(body);
  const reason = code === undefined ? undefined : SEND_ERRORS[code];
  if (reason) throw new ConvexError(reason);
  throw new Error(
    `Email Sending answered ${response.status}: ${body.slice(0, 300)}`,
  );
}

const SEND_ERRORS: Record<number, string> = {
  10101: "The email token isn't valid. Check EMAIL_TOKEN in Convex.",
  10102:
    "The email token can't send. Give it the Email Sending: Edit permission.",
  10204:
    "The sending address's domain isn't set up in Cloudflare Email Sending. Onboard it, or fix EMAIL_FROM.",
  10205: "That address has bounced before, so Cloudflare won't send to it.",
  10206:
    'Cloudflare is still setting up the sending domain. Try again in a few minutes.',
  10208:
    "On Cloudflare's free plan, emails only go to addresses verified in your Cloudflare account. Verify this address there, or copy a link instead.",
  10004:
    'Cloudflare is sending too many emails right now. Try again in a minute.',
};

function errorCode(body: string) {
  try {
    return (JSON.parse(body) as { errors?: { code?: number }[] }).errors?.[0]
      ?.code;
  } catch {
    return undefined;
  }
}
