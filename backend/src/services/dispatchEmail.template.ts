export interface DispatchEmailDetails {
  dispatchDate: string;
  courierName: string;
  courierTrackingUrl: string;
  consignment: string;
}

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
1. Delivery Times: While we're super pumped for you to get your hands on those books (usually 3–7 days), please keep in mind that delivery times might sway a bit due to courier services and some unforeseen circumstances.
2. Handle with Care: We know your books are precious cargo for you, hence we've taken extra care in packing them. If you notice any significant damage in the package, it is advisable not to accept it!
3. Not at address at time of delivery? If you cannot accept the parcel by yourself (in case of office hours or living in a hostel or PG), keep informed the concerned person who will receive the parcel on your behalf about delivery. In case it is misplaced or mishandled by them, FAST Education will not be responsible.
4. Book Check: Before diving into your study haven, give your books a once-over for any missing pages, blanks, wonky bindings, or any case of mistaken identity (wrong book received, anyone?). If you spot an issue, click a pic, immediately shoot us an email at faststudentcare@gmail.com, and do not use the book until the issue is resolved. Once you've marked it up, it's hard to replace the books!
5. Lectures Included? If your order bundled lectures, your serial key and Google Drive link are either already with you or shared through a separate email. If it's not shown in your inbox, check spam for a mail from fastserialkey@gmail.com.

Important Stuff:
Student Care Hotline: Need help? Reach out at 9584510000 or 9522564050 anytime.
Stay Updated: Exciting updates are coming your way via WhatsApp broadcast from 9584510000 or 9522564050, so save these numbers in your phone book.

Here to Help You:
Tutorial Videos: Feeling stuck? Check out the FAST Help Videos at https://tiny.cc/FastHelpVideo
Doubt Solving: Join our TG Group https://t.me/fastqueries or drop an email at letfastsolve@gmail.com
Official TG Channel: Don't miss out! Subscribe to CA SJ's Official TG Channel https://t.me/SarthakJainCA
Connect Directly: Get in touch with CA SJ on WhatsApp at 9200079000.

🛠️ Tech Support: For any tech hiccups, they've got your back! Call 9229227080.

Stay in the Loop: Subscribe to revisions and updates on CA SJ's YouTube Channel at https://youtube.com/@casj

Always remember, for lectures and books, stick to the official FAST website at https://elearn.fast.edu.in

📧 Please avoid replying to this email for any queries. Instead, ping us at faststudentcare@gmail.com.

Ready to embark on this learning adventure? 🚀
Unleash your potential with FAST Education!

Best Regards,
Delivery Team
FAST Education
99 is not enough`;
}
