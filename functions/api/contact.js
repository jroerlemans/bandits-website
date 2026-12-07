const limits = { subject: 160, email: 254, message: 5000 };
const bodyLimit = 32768;
const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;
const invalidFields = 'Enter a subject, a valid email address, and a message.';
const unavailable = 'Email delivery is currently unavailable. Please try again later.';
const deliveryError = 'Your message could not be sent. Please try again.';

function json(status, body) {
    return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function readDetails(request) {
    if (!request.body || Number(request.headers.get('Content-Length')) > bodyLimit) {
        throw new Error('Invalid contact request size');
    }
    const reader = request.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let body = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > bodyLimit) throw new Error('Invalid contact request size');
            body += decoder.decode(value, { stream: true });
        }
        return JSON.parse(body + decoder.decode());
    } finally {
        await reader.cancel();
    }
}

function contactFields(details) {
    const fields = {};
    for (const [name, limit] of Object.entries(limits)) {
        const value = details?.[name];
        if (typeof value !== 'string' || !value.trim() || Array.from(value).length > limit || !value.isWellFormed()) {
            throw new Error('Invalid contact field');
        }
        fields[name] = value.trim();
    }
    if (/[\u0000-\u001f\u007f]/.test(details.subject) || !emailPattern.test(fields.email)) {
        throw new Error('Invalid contact details');
    }
    return fields;
}

export async function onRequestPost({ request, env }) {
    const contentType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return json(415, { error: 'Unsupported form request.' });

    let fields;
    try {
        fields = contactFields(await readDetails(request));
    } catch {
        return json(400, { error: invalidFields });
    }

    const from = env.BANDITS_CONTACT_FROM?.trim();
    const to = env.BANDITS_CONTACT_TO?.trim();
    const apiKey = env.RESEND_API_KEY?.trim();
    if (!from || !to || !apiKey || !emailPattern.test(from) || !emailPattern.test(to)) {
        return json(503, { error: unavailable });
    }

    try {
        const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                from,
                to: [to],
                reply_to: fields.email,
                subject: fields.subject,
                text: fields.message.replace(/\r\n?/g, '\n'),
            }),
            redirect: 'manual',
            signal: AbortSignal.timeout(10000),
        });
        const result = await response.json();
        if (!response.ok || typeof result.id !== 'string') {
            console.error(`Resend did not accept the contact message (HTTP ${response.status})`);
            return json(502, { error: deliveryError });
        }
    } catch (error) {
        console.error(`Contact mail delivery failed (${error.name})`);
        return json(502, { error: deliveryError });
    }
    return json(200, { sent: true });
}
