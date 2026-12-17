// Recognises the few questions viewers repeat in many wordings, so one model answer serves them all.
// Diacritics are kept on purpose: "bàn" (table) and "bạn" (you) must stay different words.
// A question is matched only when nothing is left over; anything unusual goes to the model.

const words = (value: string) => value.normalize('NFC').toLocaleLowerCase('vi').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const FILLERS = /(?<= )(cho (mình|em|anh|chị|tôi) hỏi|cho hỏi|sản phẩm|cái này|mẫu này|con này|em này|shop|sốp|ad|admin|ơi|ạ|vậy|vay|thế|nhỉ|nhé|nha|đó|á|hả|z|ha|này|ấy|xin|với|mình|bạn|em|anh|chị|tôi|của|là|thì)(?= )/g;

const ASK = '( (không|ko|k|khong|chưa))?';
const INTENTS: Array<[string, RegExp]> = [
  ['price', /^(giá( tiền)?( (bao nhiêu|bn|nhiêu|sao|như nào))?|(bao nhiêu|nhiêu|bn)( tiền)?|gia( bao nhieu)?|bao nhieu( tien)?)( một (cái|chiếc|bộ))?$/],
  ['warranty', new RegExp(`^(có )?((được )?bảo hành|bao hanh)( (bao lâu|mấy năm|mấy tháng|sao|như nào|bao lau))?${ASK}$`)],
  ['colors', /^((có )?(những |mấy )?màu( (gì|nào|sao))?|có mấy màu|mấy màu)( (không|ko|k))?$/],
  ['size', /^(kích thước|kích cỡ|kt)( (bao nhiêu|sao|như nào))?$/],
  ['material', /^((làm )?(bằng )?chất liệu( (gì|sao|như nào))?|(được )?làm (bằng|từ) (gì|chất liệu gì))$/],
  ['shipping', /^((phí )?(ship|vận chuyển|giao hàng)( (bao nhiêu|sao|như nào|bao lâu))?|bao lâu( (mới|thì))? (nhận được|nhận|giao|tới)( hàng)?|có (free ?ship|miễn phí ship)( (không|ko|k))?)$/],
  ['returns', new RegExp(`^(có )?(được )?(đổi trả|trả hàng|hoàn hàng)( được)?( (sao|như nào))?${ASK}$`)],
  ['stock', new RegExp(`^(còn hàng|còn không|còn ko|hết hàng)${ASK}$`)],
];

/** Intent of a question about `productName`, or null when the wording needs the model. */
export function questionIntent(question: string, productName: string, cartNumber?: number): string | null {
  let text = ` ${words(question)} `;
  if (cartNumber) text = text.replace(new RegExp(`(?<= )((sản phẩm|mã) )?số ${cartNumber}(?= )`, 'g'), '').replace(/ +/g, ' ');
  // Drop the longest run of the product's own name ("ghế", "bàn nâng hạ").
  const name = words(productName).split(' ');
  for (let length = name.length; length > 0; length--) {
    let found = false;
    for (let start = 0; start + length <= name.length && !found; start++) {
      const part = ` ${name.slice(start, start + length).join(' ')} `;
      // A single word only counts when it is the leading noun of the name.
      if ((length > 1 || start === 0) && text.includes(part)) { text = text.replace(part, ' '); found = true; }
    }
    if (found) break;
  }
  // Twice, because neighbouring fillers share a space.
  text = ` ${text.replace(FILLERS, '').replace(/ +/g, ' ').trim()} `.replace(FILLERS, '').replace(/ +/g, ' ').trim();
  return INTENTS.find(([, pattern]) => pattern.test(text))?.[0] || null;
}

/** Whether the question mentions this product by its leading noun or two consecutive words of its name. */
export function mentionsProduct(question: string, productName: string): boolean {
  const text = ` ${words(question)} `;
  const name = words(productName).split(' ');
  return text.includes(` ${name[0]} `) || name.some((word, index) => index > 0 && text.includes(` ${name[index - 1]} ${word} `));
}
