import nodemailer from "nodemailer";

export interface MailDeliveryResult {
  delivered: boolean;
  provider?: "resend" | "smtp";
  reason?: "NOT_CONFIGURED" | "SEND_FAILED";
  error?: string;
}

interface ResolvedMailConfig {
  resendApiKey?: string;
  smtpHost?: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPass?: string;
  from: string;
}

function resolveMailConfig(): ResolvedMailConfig {
  const resendApiKey = process.env.RESEND_API_KEY?.trim() || undefined;
  const smtpUser = process.env.SMTP_USER?.trim() || undefined;
  const smtpPass = process.env.SMTP_PASS?.trim() || undefined;
  const rawHost = process.env.SMTP_HOST?.trim() || undefined;
  const smtpHost =
    rawHost ||
    (smtpUser && smtpUser.toLowerCase().endsWith("@gmail.com")
      ? "smtp.gmail.com"
      : undefined);

  const parsedPort = Number(process.env.SMTP_PORT || "");
  const smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const smtpSecure =
    process.env.SMTP_SECURE !== undefined
      ? process.env.SMTP_SECURE === "true"
      : smtpPort === 465;

  const from =
    process.env.EMAIL_FROM?.trim() ||
    (smtpUser ? `FinPilot <${smtpUser}>` : "FinPilot <onboarding@resend.dev>");

  return {
    resendApiKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    from,
  };
}

export function isMailerConfigured(): boolean {
  const cfg = resolveMailConfig();
  return Boolean(cfg.resendApiKey || (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass));
}

export function buildPasswordResetUrl(
  originHeader: string | undefined,
  token: string,
): string {
  const explicitUrl = process.env.FRONTEND_URL?.trim();
  const hostEnv = process.env.FRONTEND_HOST?.trim();

  let baseUrl = "";
  if (explicitUrl && /^https?:\/\//i.test(explicitUrl)) {
    baseUrl = explicitUrl.replace(/\/$/, "");
  } else if (hostEnv) {
    baseUrl = /^https?:\/\//i.test(hostEnv)
      ? hostEnv.replace(/\/$/, "")
      : `https://${hostEnv.replace(/\/$/, "")}`;
  } else if (
    originHeader &&
    /^https?:\/\//i.test(originHeader) &&
    !/^https?:\/\/localhost(?::\d+)?$/i.test(originHeader)
  ) {
    baseUrl = originHeader.replace(/\/$/, "");
  } else if (originHeader && /^http:\/\/localhost(?::\d+)?$/i.test(originHeader)) {
    baseUrl = originHeader.replace(/\/$/, "");
  } else if (process.env.NODE_ENV === "production") {
    baseUrl = "https://finpilot-web-o29o.onrender.com";
  } else {
    baseUrl = "http://localhost:3000";
  }

  return `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
}

function renderResetEmailHtml(fullName: string | null, resetUrl: string): string {
  const greeting = fullName ? `Hi ${fullName.replace(/[<>]/g, "")},` : "Hi there,";
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0b1020;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e5e7eb;">
    <div style="max-width:520px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:16px;padding:28px;">
      <div style="font-size:18px;font-weight:700;color:#ffffff;margin-bottom:8px;">FinPilot Password Reset</div>
      <p style="font-size:14px;line-height:1.6;color:#d1d5db;margin:0 0 16px;">${greeting}</p>
      <p style="font-size:14px;line-height:1.6;color:#d1d5db;margin:0 0 22px;">
        We received a request to reset the password for your FinPilot account. Click the button below to choose a new password. This link expires in 30 minutes.
      </p>
      <div style="margin:24px 0;">
        <a href="${resetUrl}" style="display:inline-block;background:#6366f1;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
          Reset Password
        </a>
      </div>
      <p style="font-size:12px;line-height:1.5;color:#9ca3af;margin:0 0 8px;">
        Or copy and paste this link into your browser:
      </p>
      <p style="font-size:12px;line-height:1.5;color:#818cf8;word-break:break-all;margin:0 0 20px;">
        ${resetUrl}
      </p>
      <hr style="border:none;border-top:1px solid #1f2937;margin:20px 0;" />
      <p style="font-size:11px;color:#6b7280;margin:0;">
        If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  </body>
</html>`;
}

export async function sendPasswordResetEmail(input: {
  to: string;
  fullName: string | null;
  resetUrl: string;
}): Promise<MailDeliveryResult> {
  const cfg = resolveMailConfig();
  const subject = "Reset your FinPilot password";
  const text = [
    input.fullName ? `Hi ${input.fullName},` : "Hi,",
    "",
    "We received a request to reset your FinPilot account password.",
    "Open this link to set a new password (valid for 30 minutes):",
    input.resetUrl,
    "",
    "If you did not request this, you can safely ignore this email.",
  ].join("\n");
  const html = renderResetEmailHtml(input.fullName, input.resetUrl);

  if (cfg.resendApiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: cfg.from,
          to: [input.to],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        return {
          delivered: false,
          provider: "resend",
          reason: "SEND_FAILED",
          error: body || `Resend returned ${response.status}`,
        };
      }
      return { delivered: true, provider: "resend" };
    } catch (err) {
      return {
        delivered: false,
        provider: "resend",
        reason: "SEND_FAILED",
        error: err instanceof Error ? err.message : "Resend request failed",
      };
    }
  }

  if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpSecure,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });
      await transporter.sendMail({
        from: cfg.from,
        to: input.to,
        subject,
        text,
        html,
      });
      return { delivered: true, provider: "smtp" };
    } catch (err) {
      return {
        delivered: false,
        provider: "smtp",
        reason: "SEND_FAILED",
        error: err instanceof Error ? err.message : "SMTP send failed",
      };
    }
  }

  return {
    delivered: false,
    reason: "NOT_CONFIGURED",
  };
}
