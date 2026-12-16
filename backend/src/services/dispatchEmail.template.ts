export interface DispatchEmailDetails {
  dispatchDate: string;
  courierName: string;
  courierTrackingUrl: string;
  consignment: string;
}

export function buildDispatchEmailDetails(
  order: { dispatchDate?: string; courierName?: string; courierTrackingUrl?: string; createdAt: Date },
  items: Array<{ productName?: string; bookName: string }>,
  uploadedAt = order.createdAt,
): DispatchEmailDetails {
  const dispatchDate = order.dispatchDate
    ? order.dispatchDate.split('-').reverse().map((part, index) => index === 2 ? part.slice(-2) : part).join('-')
    : new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit',
    }).format(uploadedAt).replace(/\//g, '-');
  const consignment = [...new Set(items.map((item) => item.productName || item.bookName).filter(Boolean))].join(', ');

  return {
    dispatchDate,
    courierName: order.courierName || '—',
    courierTrackingUrl: order.courierTrackingUrl || '—',
    consignment: consignment || 'your order',
  };
}

const deliveryNotes = [
  ["Delivery Times:", "While we're super pumped for you to get your hands on those books (usually 3–7 days), please keep in mind that delivery times might sway a bit due to courier services and some unforeseen circumstances."],
  ["Handle with Care:", "We know your books are precious cargo for you, hence we've taken extra care in packing them. If you notice any significant damage in the package, it is advisable not to accept it!"],
  ["Not at address at time of delivery?", "If you cannot accept the parcel by yourself (in case of office hours or living in a hostel or PG), keep informed the concerned person who will receive the parcel on your behalf about delivery. In case it is misplaced or mishandled by them, FAST Education will not be responsible."],
  ["Book Check:", "Before diving into your study haven, give your books a once-over for any missing pages, blanks, wonky bindings, or any case of mistaken identity (wrong book received, anyone?). If you spot an issue, click a pic, immediately shoot us an email at faststudentcare@gmail.com, and do not use the book until the issue is resolved. Once you've marked it up, it's hard to replace the books!"],
  ["Lectures Included?", "If your order bundled lectures, your serial key and Google Drive link are either already with you or shared through a separate email. If it's not shown in your inbox, check spam for a mail from fastserialkey@gmail.com."],
];

export function dispatchEmailText(name: string, trackingId: string, details: DispatchEmailDetails) {
  return `Dear ${name},

Hope this message finds you in great spirits! We are thrilled to share that your consignment of Books of ${details.consignment} is now on the move! Here are some important details you will want to know:

Dispatch Details:
• Tracking Number: ${trackingId}
• Dispatch Date: ${details.dispatchDate}
• Couriered Through: ${details.courierName}
• Track Your Package at: ${details.courierTrackingUrl}

A quick heads-up: Kindly note that the books are picked up by the courier partner on the dispatch date and the status on the courier partner's site may take a day or two to update.

Important Points to Remember:
${deliveryNotes.map(([label, note], index) => `${index + 1}. ${label} ${note}`).join('\n')}

Important Stuff:
Student Care Hotline: Need help? Reach out at 9584510000 or 9522564050 anytime.
Stay Updated: Exciting updates are coming your way via WhatsApp broadcast from 9584510000 or 9522564050, so save these numbers in your phone book.

Here to Help You:
Tutorial Videos: Feeling stuck? Check out the FAST Help Videos at https://tiny.cc/FastHelpVideo
🛠️ Tech Support: For any tech hiccups, they've got your back! Call 9229227080.

Always remember, for lectures and books, stick to the official FAST website at https://fast.edu.in

📧 Please avoid replying to this email for any queries. Instead, ping us at faststudentcare@gmail.com.

Ready to embark on this learning adventure? 🚀
Unleash your potential with FAST Education!

Best Regards,

Fast Education
Dispatch Team
Phone: 9584510000
Email: faststudentcare@gmail.com
Website: www.fast.edu.in
Address: M1- Trade Center, South Tukoganj, Indore (MP), 452002`;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const blue = '#1155cc';
const red = '#ff0000';
const green = '#38761d';

function link(url: string, label = url, color = red) {
  return `<a href="${escapeHtml(url)}" style="color:${color};text-decoration:underline;">${escapeHtml(label)}</a>`;
}

function mailLink(address: string, color = red) {
  return link(`mailto:${address}`, address, color);
}

function phoneLink(number: string, color: string) {
  return link(`tel:+91${number}`, number, color);
}

function icon(symbol: string) {
  return `<span style="font-size:28px;line-height:1;vertical-align:baseline;">${symbol}</span>`;
}

function brandIcon(name: 'whatsapp') {
  return `<img src="https://stock.coachingfast.in/dispatch-email/${name}.png" alt="WhatsApp" width="26" height="26" style="border:0;vertical-align:baseline;">`;
}

// Inline (cid) images attached by email.service.ts so the logos show without hosting.
export const DISPATCH_EMAIL_LOGOS = [
  { cid: 'fast-round-logo', fileName: 'fast_round_logo.png' },
  { cid: 'fast-logo', fileName: 'fast_logo.png' },
] as const;

function socialIcon(href: string, background: string, label: string) {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;width:22px;height:22px;line-height:22px;border-radius:50%;background:${background};color:#fff;font-size:11px;font-weight:bold;text-align:center;text-decoration:none;margin-left:4px;">${label}</a>`;
}

function signatureContact(symbol: string, content: string) {
  return `<div><span style="color:#e53935;">${symbol}</span>&nbsp; ${content}</div>`;
}

function signatureHtml() {
  const dark = (url: string, label: string) => link(url, label, '#202124');
  return `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:12px;font-family:Arial,Helvetica,sans-serif;">
    <tr>
      <td style="padding:0 16px 10px 0;vertical-align:middle;">
        <img src="cid:fast-round-logo" alt="Fast Education" width="72" style="display:block;width:72px;height:auto;border:0;">
      </td>
      <td style="padding:0 20px 10px 0;vertical-align:middle;border-right:1px solid #e53935;">
        <div style="font-size:15px;font-weight:bold;color:#202124;">Fast Education</div>
        <div style="font-size:12px;color:#202124;">Dispatch Team</div>
      </td>
      <td style="padding:0 0 10px 20px;vertical-align:middle;font-size:11px;line-height:2;">
        ${signatureContact('&#9742;', dark('tel:+919584510000', '9584510000'))}
        ${signatureContact('&#9993;', dark('mailto:faststudentcare@gmail.com', 'faststudentcare@gmail.com'))}
        ${signatureContact('&#127760;', dark('https://www.fast.edu.in', 'www.fast.edu.in'))}
        ${signatureContact('&#128205;', 'M1- Trade Center, South Tukoganj, Indore (MP), 452002')}
      </td>
    </tr>
    <tr>
      <td colspan="3" style="border-top:1px solid #e53935;padding-top:6px;">
        <table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
          <tr>
            <td style="vertical-align:middle;"><img src="cid:fast-logo" alt="F.A.S.T" width="96" style="display:block;width:96px;height:auto;border:0;"></td>
            <td style="vertical-align:middle;text-align:right;white-space:nowrap;">
              ${socialIcon('https://www.facebook.com/people/FAST-Education/100092834923160/?mibextid=2JQ9oc', '#1877f2', 'f')}
              ${socialIcon('https://www.instagram.com/fast.edu.in/?igshid=OGQ5ZDc2ODk2ZA%3D%3D', '#d6249f', 'IG')}
              ${socialIcon('https://t.me/SarthakJainCA', '#229ed9', '&#9992;')}
              ${socialIcon('https://youtube.com/%40casj', '#ff0000', '&#9654;')}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>`;
}

export function dispatchEmailHtml(name: string, trackingId: string, details: DispatchEmailDetails) {
  const trackingUrl = details.courierTrackingUrl;
  const trackingLink = /^https?:\/\/[^\s]+$/i.test(trackingUrl)
    ? link(trackingUrl, trackingUrl, blue)
    : escapeHtml(trackingUrl);
  const notes = deliveryNotes.map(([label, note]) => {
    const content = escapeHtml(note)
      .replace('faststudentcare@gmail.com', mailLink('faststudentcare@gmail.com', blue))
      .replace('check spam for a mail from fastserialkey@gmail.com', `<strong>check spam for a mail from ${mailLink('fastserialkey@gmail.com', blue)}</strong>`);
    return `<li style="margin:0 0 10px;"><strong>${label}</strong> ${content}</li>`;
  }).join('');

  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background-color:#fff;">
<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.28;color:#000;background-color:#fff;text-align:left;">
  <p style="margin:0 0 20px;">Dear ${escapeHtml(name)},</p>
  <p style="margin:0 0 17px;">Hope this message finds you in great spirits! ${icon('🌟')} We are thrilled to share that your consignment of <strong>Books of ${escapeHtml(details.consignment)}</strong> is now on the move! Here are some important details you will want to know:</p>

  <p style="margin:0 0 18px;"><strong>Dispatch Details:</strong></p>
  <ul style="margin:0 0 26px;padding-left:34px;">
    <li>Tracking Number: ${escapeHtml(trackingId)}</li>
    <li>Dispatch Date: ${escapeHtml(details.dispatchDate)}</li>
    <li>Couriered Through: ${escapeHtml(details.courierName)}</li>
    <li>Track Your Package at: ${trackingLink}</li>
  </ul>

  <p style="margin:0 0 17px;"><strong>A quick heads-up:</strong> Kindly note that the books are picked up by the courier partner on the dispatch date and the status on the courier partner's site may take a day or two to update.</p>
  <p style="margin:0 0 17px;"><strong>Important Points to Remember:</strong></p>
  <ol style="margin:0 0 32px;padding-left:48px;">${notes}</ol>

  <p style="margin:0 0 14px;"><strong>Important Stuff:</strong></p>
  <div>${icon('📱')} <strong>Student Care Hotline:</strong> Need help? Reach out at 9584510000 or ${phoneLink('9522564050', blue)} anytime.</div>
  <div style="margin-bottom:16px;">${brandIcon('whatsapp')} <strong>Stay Updated:</strong> Exciting updates are coming your way via WhatsApp broadcast from ${phoneLink('9584510000', green)} or ${phoneLink('9522564050', green)}, so save these numbers in your phone book.</div>

  <p style="margin:0;"><strong>Here to Help You:</strong></p>
  <div>${icon('📹')} <strong>Tutorial Videos:</strong> Feeling stuck? Check out the FAST Help Videos at ${link('https://tiny.cc/FastHelpVideo', 'https://tiny.cc/FastHelpVideo', blue)}</div>
  <div style="margin-bottom:15px;"></div>
  <div style="margin-bottom:15px;">${icon('🛠️')} <strong>Tech Support:</strong> For any tech hiccups, they've got your back! Call <strong>9229227080</strong>.</div>
  <div style="margin-bottom:22px;">${icon('🌐')} Always remember, for lectures and books, stick to the <strong>official FAST website</strong> at ${link('https://fast.edu.in', 'fast.edu.in', blue)}</div>
  <div style="margin-bottom:24px;">${icon('📧')} <strong>Please avoid replying to this email for any queries</strong>. Instead, ping us at ${mailLink('faststudentcare@gmail.com', blue)}.</div>

  <p style="margin:0 0 17px;">Ready to embark on this learning adventure? ${icon('🚀')}</p>
  <p style="margin:0 0 17px;">Unleash your potential with FAST Education!</p>
  <p style="margin:0 0 17px;">Best Regards,</p>
  ${signatureHtml()}
</div>
</body>
</html>`;
}
