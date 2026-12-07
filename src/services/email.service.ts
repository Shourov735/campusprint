import nodemailer, { type Transporter } from "nodemailer";

export interface EmailSendResult {
  messageId: string;
  previewUrl?: string | false;
}

export interface EmailSender {
  sendPasswordResetOtp(to: string, otp: string, expiryMinutes?: number): Promise<EmailSendResult>;
}

export function createEmailService(customTransporter?: Transporter): EmailSender {
  let cachedTransporter: Transporter | undefined = customTransporter;
  let usingEthereal = false;

  async function getTransporter(): Promise<Transporter | null> {
    if (cachedTransporter) {
      return cachedTransporter;
    }

    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const port = Number(process.env.SMTP_PORT ?? 587);

    if (host && user && pass) {
      cachedTransporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass }
      });
      usingEthereal = false;
      return cachedTransporter;
    }

    if (process.env.NODE_ENV === "test") {
      return null;
    }

    // Development fallback: Ethereal test inbox (does not deliver to real inboxes)
    try {
      const testAccount = await nodemailer.createTestAccount();
      cachedTransporter = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass
        }
      });
      usingEthereal = true;
      console.warn(
        "[Email] SMTP_USER/SMTP_PASS not set in .env — using Ethereal test inbox (no real email delivered)."
      );
      return cachedTransporter;
    } catch (err) {
      console.warn("[Email] Ethereal unavailable, falling back to console OTP logging:", err);
      return null;
    }
  }

  return {
    async sendPasswordResetOtp(
      to: string,
      otp: string,
      expiryMinutes = 10
    ): Promise<EmailSendResult> {
      const transporter = await getTransporter();
      const smtpUser = process.env.SMTP_USER?.trim();
      const envFrom = process.env.SMTP_FROM?.trim();
      const from =
        envFrom && !(smtpUser && envFrom.includes("campusprint.local"))
          ? envFrom
          : smtpUser
            ? `CampusPrint <${smtpUser}>`
            : "CampusPrint <no-reply@campusprint.local>";

      if (!transporter) {
        if (process.env.NODE_ENV !== "test") {
          console.log(`[Email DEV Fallback] Password Reset OTP for ${to}: ${otp} (expires in ${expiryMinutes}m)`);
        }
        return { messageId: `dev-otp-${Date.now()}` };
      }

      const info = await transporter.sendMail({
        from,
        to,
        subject: "CampusPrint — Your Password Reset OTP",
        text: [
          "Hello,",
          "",
          `Your CampusPrint password reset OTP is: ${otp}`,
          `This code expires in ${expiryMinutes} minutes.`,
          "",
          "If you did not request a password reset, you can safely ignore this email."
        ].join("\n"),
        html: `
          <div style="font-family: system-ui, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
            <h2 style="margin: 0 0 12px; color: #111827;">CampusPrint Password Reset</h2>
            <p style="color: #374151; line-height: 1.5;">Use the 6-digit verification code below to reset your password. It expires in <strong>${expiryMinutes} minutes</strong>.</p>
            <div style="margin: 20px 0; padding: 16px; background: #f3f4f6; border-radius: 8px; text-align: center; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #111827;">
              ${otp}
            </div>
            <p style="color: #6b7280; font-size: 13px;">If you did not request this, you can safely ignore this email.</p>
          </div>
        `
      });

      const previewUrl = nodemailer.getTestMessageUrl(info);
      if (usingEthereal && previewUrl) {
        console.log(`[Email] Ethereal preview URL for ${to}: ${previewUrl}`);
      } else {
        console.log(`[Email] Password reset OTP sent to ${to} (messageId: ${info.messageId})`);
      }

      return {
        messageId: info.messageId,
        previewUrl
      };
    }
  };
}
