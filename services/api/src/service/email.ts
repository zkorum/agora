import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import nodemailer, { type Transporter } from "nodemailer";
import { config, log } from "@/app.js";
import { dependencyCall } from "@/shared-backend/dependencyDiagnostics.js";
import { codeToString } from "@/crypto.js";
import type { SupportedDisplayLanguageCodes } from "@/shared/languages.js";

// Lazy-initialized: only created when actually sending emails (production)
// This avoids crashing in development where SES is not configured
let transporter: Transporter | undefined;

function getTransporter(): Transporter {
    if (transporter === undefined) {
        const sesClient = new SESv2Client({
            region: config.AWS_SES_REGION,
        });
        transporter = nodemailer.createTransport({
            SES: { sesClient, SendEmailCommand },
        });
    }
    return transporter;
}

interface SendEmailProps {
    purpose: "otp" | "budget_alert";
    to: string;
    subject: string;
    text: string;
    html?: string;
}

export async function sendEmail({
    purpose,
    to,
    subject,
    text,
    html,
}: SendEmailProps): Promise<void> {
    await dependencyCall({
        dependency: "ses",
        operation: "SendEmail",
        region: config.AWS_SES_REGION,
        purpose,
        contentMode: "raw",
        run: () =>
            getTransporter().sendMail({
                from: `"Agora Citizen Network" <${config.EMAIL_FROM_ADDRESS}>`,
                to,
                subject,
                text,
                html,
            }),
    });
    log.info(
        { event: "email_accepted", provider: "ses", purpose },
        "SES accepted email",
    );
}

interface OtpEmailTranslation {
    subject: string;
    text: (code: string) => string;
}

const otpEmailTranslations: Record<
    SupportedDisplayLanguageCodes,
    OtpEmailTranslation
> = {
    en: {
        subject: "Your Agora confirmation code",
        text: (code) =>
            `Your confirmation code is ${code}\n\nEnter it shortly in the same browser/device that you used for your authentication request.\n\nIf you didn't request this email, there's nothing to worry about: you can safely ignore it.`,
    },
    de: {
        subject: "Ihr Bestätigungscode für Agora",
        text: (code) =>
            `Ihr Bestätigungscode lautet ${code}\n\nGeben Sie den Code zeitnah auf demselben Gerät und im selben Browser ein, in dem Sie ihn angefordert haben.\n\nWenn Sie diese E-Mail nicht angefordert haben, können Sie sie einfach ignorieren.`,
    },
    hi: {
        subject: "Agora के लिए आपका सत्यापन कोड",
        text: (code) =>
            `आपका सत्यापन कोड है: ${code}\n\nइसे जल्द ही उसी डिवाइस और ब्राउज़र में दर्ज करें जिससे आपने सत्यापन का अनुरोध किया था।\n\nअगर आपने यह ईमेल नहीं माँगा था, तो चिंता न करें। आप इसे अनदेखा कर सकते हैं।`,
    },
    es: {
        subject: "Su código de confirmación de Agora",
        text: (code) =>
            `Su código de confirmación es ${code}\n\nIntrodúzcalo pronto en el mismo navegador/dispositivo que utilizó para su solicitud de autenticación.\n\nSi no solicitó este correo electrónico, no se preocupe: puede ignorarlo con tranquilidad.`,
    },
    fr: {
        subject: "Votre code de confirmation Agora",
        text: (code) =>
            `Votre code de confirmation est ${code}\n\nSaisissez-le rapidement dans le même navigateur/appareil que celui utilisé pour votre demande d'authentification.\n\nSi vous n'avez pas demandé cet e-mail, ne vous inquiétez pas : vous pouvez l'ignorer en toute sécurité.`,
    },
    "zh-Hans": {
        subject: "您的 Agora 确认码",
        text: (code) =>
            `您的确认码是 ${code}\n\n请尽快在您发起身份验证请求的同一浏览器/设备上输入此确认码。\n\n如果您没有请求此邮件，无需担心，请放心忽略。`,
    },
    "zh-Hant": {
        subject: "您的 Agora 確認碼",
        text: (code) =>
            `您的確認碼是 ${code}\n\n請儘快在您發起身份驗證請求的同一瀏覽器/裝置上輸入此確認碼。\n\n如果您沒有請求此郵件，無需擔心，請放心忽略。`,
    },
    ja: {
        subject: "Agora 認証コード",
        text: (code) =>
            `認証コードは ${code} です\n\n認証リクエストを行ったブラウザ/デバイスで速やかにご入力ください。\n\nこのメールに心当たりがない場合は、無視していただいて問題ありません。`,
    },
    ar: {
        subject: "رمز التأكيد الخاص بك في Agora",
        text: (code) =>
            `رمز التأكيد الخاص بك هو ${code}\n\nأدخله في أقرب وقت في نفس المتصفح/الجهاز الذي استخدمته لطلب المصادقة.\n\nإذا لم تطلب هذا البريد الإلكتروني، فلا داعي للقلق: يمكنك تجاهله بأمان.`,
    },
    he: {
        subject: "קוד האימות שלך ב-Agora",
        text: (code) =>
            `קוד האימות שלך הוא ${code}\n\nהזן אותו בהקדם באותו דפדפן/מכשיר שבו השתמשת לבקשת האימות.\n\nאם לא ביקשת את המייל הזה, אין מה לדאוג: אפשר להתעלם ממנו בביטחון.`,
    },
    fa: {
        subject: "کد تأیید شما در Agora",
        text: (code) =>
            `کد تأیید شما ${code} است\n\nآن را در همان مرورگر/دستگاهی که برای درخواست احراز هویت استفاده کردید وارد کنید.\n\nاگر این ایمیل را درخواست نکرده‌اید، نگران نباشید: می‌توانید با خیال راحت آن را نادیده بگیرید.`,
    },
    ky: {
        subject: "Agora тастыктоо кодуңуз",
        text: (code) =>
            `Тастыктоо кодуңуз ${code}\n\nАны аутентификация сурамыңызда колдонгон браузерге/түзмөккө тезирээк киргизиңиз.\n\nЭгер бул катты сиз сурабасаңыз, тынчсызданбаңыз: аны көңүл бурбай коюңуз.`,
    },
    ru: {
        subject: "Ваш код подтверждения Agora",
        text: (code) =>
            `Ваш код подтверждения: ${code}\n\nВведите его в том же браузере/устройстве, с которого вы отправили запрос на аутентификацию.\n\nЕсли вы не запрашивали это письмо, не беспокойтесь: просто проигнорируйте его.`,
    },
};

interface SendOtpEmailProps {
    email: string;
    otp: number;
    languageCode: SupportedDisplayLanguageCodes;
}

export async function sendOtpEmail({
    email,
    otp,
    languageCode,
}: SendOtpEmailProps): Promise<void> {
    const code = codeToString(otp);
    const translation = otpEmailTranslations[languageCode];
    await sendEmail({
        purpose: "otp",
        to: email,
        subject: translation.subject,
        text: translation.text(code),
    });
}
