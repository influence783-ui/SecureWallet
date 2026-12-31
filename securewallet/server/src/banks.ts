// Country + local bank / wallet directory (Binance-style P2P payment
// methods). The account's country decides which local banks and wallets
// the user can add. Pakistan is the default for existing accounts.
// Real logo files are used where the user supplied them (Easypaisa,
// JazzCash, Bank Alfalah); other entries render a brand-colour monogram
// badge — never a copied or invented logo image.

export interface BankEntry {
  key: string;
  name: string;
  short: string;
  color: string;
  kind: "bank" | "wallet";
}

export interface CountryEntry {
  code: string;
  name: string;
  flag: string;
  dial: string;
  currency: string;
  banks: BankEntry[];
}

const b = (key: string, name: string, short: string, color: string): BankEntry =>
  ({ key, name, short, color, kind: "bank" });
const w = (key: string, name: string, short: string, color: string): BankEntry =>
  ({ key, name, short, color, kind: "wallet" });

export const COUNTRIES: CountryEntry[] = [
  {
    code: "PK", name: "Pakistan", flag: "🇵🇰", dial: "+92", currency: "PKR",
    banks: [
      w("jazzcash", "JazzCash", "JC", "#b91c1c"),
      w("easypaisa", "Easypaisa", "EP", "#0a7a42"),
      b("ubl", "UBL — United Bank Limited", "UBL", "#0b6e4f"),
      b("hbl", "HBL — Habib Bank Limited", "HBL", "#007a3d"),
      b("bank-alfalah", "Bank Alfalah", "BA", "#c8102e"),
      b("meezan", "Meezan Bank", "MB", "#5b2d8e"),
      b("mcb", "MCB Bank", "MCB", "#0a5c36"),
      b("allied", "Allied Bank", "ABL", "#f26522"),
      b("askari", "Askari Bank", "AKB", "#00539b"),
      b("faysal", "Faysal Bank", "FB", "#7a1f3d"),
      b("bankislami", "BankIslami Pakistan", "BI", "#0e7c61"),
      b("habib-metro", "Habib Metropolitan Bank", "HMB", "#8a1538"),
      b("soneri", "Soneri Bank", "SB", "#b8860b"),
      b("js-bank", "JS Bank", "JS", "#1b3a6b"),
      b("summit", "Summit Bank", "SMB", "#005a8b"),
      b("sindh-bank", "Sindh Bank", "SND", "#0a6e6e"),
      b("bop", "The Bank of Punjab (BOP)", "BOP", "#006400"),
      b("nbp", "National Bank of Pakistan (NBP)", "NBP", "#0b3d5c"),
      b("scb-pk", "Standard Chartered Pakistan", "SC", "#0473ea"),
      b("dubai-islamic-pk", "Dubai Islamic Bank Pakistan", "DIB", "#8c6a1d"),
      b("al-baraka-pk", "Al Baraka Bank Pakistan", "ABP", "#c8102e"),
      b("mcb-islamic", "MCB Islamic Bank", "MIB", "#0a5c36"),
      b("silkbank", "Silkbank", "SILK", "#6d28d9"),
      b("samba-pk", "Samba Bank Pakistan", "SAM", "#0e4d92"),
      b("bank-of-khyber", "The Bank of Khyber (BOK)", "BOK", "#14532d"),
      b("ztbl", "ZTBL — Zarai Taraqiati Bank", "ZTBL", "#166534"),
      b("naya-pay", "NayaPay", "NP", "#111827"),
      b("sada-pay", "SadaPay", "SP", "#0f766e"),
      b("raast", "Raast (IBAN / mobile)", "RAAST", "#1d4ed8"),
    ],
  },
  {
    code: "IN", name: "India", flag: "🇮🇳", dial: "+91", currency: "INR",
    banks: [
      w("upi", "UPI", "UPI", "#097939"), w("paytm", "Paytm", "PTM", "#00b9f1"),
      w("phonepe", "PhonePe", "PPE", "#5f259f"), w("gpay-in", "Google Pay", "GP", "#1a73e8"),
      b("sbi", "State Bank of India (SBI)", "SBI", "#22409a"),
      b("hdfc", "HDFC Bank", "HDFC", "#004c8f"), b("icici", "ICICI Bank", "ICICI", "#ae282e"),
      b("axis", "Axis Bank", "AXIS", "#97144d"), b("kotak", "Kotak Mahindra Bank", "KOTAK", "#ed1c24"),
      b("pnb", "Punjab National Bank", "PNB", "#a6192e"), b("bob", "Bank of Baroda", "BOB", "#f26522"),
      b("canara", "Canara Bank", "CAN", "#0094d9"), b("yes-bank", "Yes Bank", "YES", "#00518f"),
      b("idfc", "IDFC First Bank", "IDFC", "#9c1c26"),
    ],
  },
  {
    code: "BD", name: "Bangladesh", flag: "🇧🇩", dial: "+880", currency: "BDT",
    banks: [
      w("bkash", "bKash", "bK", "#e2136e"), w("nagad", "Nagad", "NG", "#ee4023"),
      w("rocket-bd", "Rocket (DBBL)", "RK", "#8a1538"),
      b("dbbl", "Dutch-Bangla Bank", "DBBL", "#0b6e4f"), b("brac-bank", "BRAC Bank", "BRAC", "#00539b"),
      b("eastern-bank", "Eastern Bank", "EBL", "#0a5c36"), b("city-bank-bd", "City Bank", "CITY", "#c8102e"),
      b("islami-bank-bd", "Islami Bank Bangladesh", "IBBL", "#0e7c61"),
      b("sonali", "Sonali Bank", "SON", "#b8860b"), b("pubali", "Pubali Bank", "PUB", "#1b3a6b"),
    ],
  },
  {
    code: "AE", name: "United Arab Emirates", flag: "🇦🇪", dial: "+971", currency: "AED",
    banks: [
      b("emirates-nbd", "Emirates NBD", "ENBD", "#003da5"), b("fab", "First Abu Dhabi Bank (FAB)", "FAB", "#0b1f4a"),
      b("adcb", "Abu Dhabi Commercial Bank (ADCB)", "ADCB", "#c8102e"),
      b("mashreq", "Mashreq Bank", "MSHQ", "#f26522"), b("dib-ae", "Dubai Islamic Bank", "DIB", "#8c6a1d"),
      b("rakbank", "RAKBANK", "RAK", "#8a1538"), b("cbd-ae", "Commercial Bank of Dubai", "CBD", "#00539b"),
      b("adib", "Abu Dhabi Islamic Bank (ADIB)", "ADIB", "#0e7c61"),
    ],
  },
  {
    code: "SA", name: "Saudi Arabia", flag: "🇸🇦", dial: "+966", currency: "SAR",
    banks: [
      b("alrajhi", "Al Rajhi Bank", "ARB", "#0b6e4f"), b("snb", "Saudi National Bank (SNB)", "SNB", "#0a5c36"),
      b("riyad-bank", "Riyad Bank", "RIB", "#00539b"), b("alinma", "Alinma Bank", "INMA", "#8c6a1d"),
      b("sab", "Saudi Awwal Bank (SAB)", "SAB", "#c8102e"), b("anb", "Arab National Bank", "ANB", "#1b3a6b"),
      w("stc-pay", "STC Pay", "STC", "#5f259f"),
    ],
  },
  {
    code: "GB", name: "United Kingdom", flag: "🇬🇧", dial: "+44", currency: "GBP",
    banks: [
      b("barclays", "Barclays", "BAR", "#00aeef"), b("hsbc-uk", "HSBC UK", "HSBC", "#db0011"),
      b("lloyds", "Lloyds Bank", "LLOY", "#006a4d"), b("natwest", "NatWest", "NW", "#42145f"),
      b("santander-uk", "Santander UK", "SAN", "#ec0000"), b("halifax", "Halifax", "HAL", "#005eb8"),
      w("monzo", "Monzo", "MON", "#ff3464"), w("revolut-gb", "Revolut", "REV", "#111827"),
      w("wise-gb", "Wise", "WISE", "#163300"),
    ],
  },
  {
    code: "US", name: "United States", flag: "🇺🇸", dial: "+1", currency: "USD",
    banks: [
      b("chase", "JPMorgan Chase", "CHASE", "#117aca"), b("bofa", "Bank of America", "BofA", "#e31837"),
      b("wells-fargo", "Wells Fargo", "WF", "#d71e2b"), b("citi", "Citibank", "CITI", "#2557d6"),
      b("capital-one", "Capital One", "C1", "#004879"), b("us-bank", "U.S. Bank", "USB", "#0c2074"),
      w("zelle", "Zelle", "ZELLE", "#6d1ed4"), w("cash-app", "Cash App", "CASH", "#00d632"),
      w("venmo", "Venmo", "VEN", "#008cff"), w("paypal-us", "PayPal", "PP", "#003087"),
    ],
  },
  {
    code: "CA", name: "Canada", flag: "🇨🇦", dial: "+1", currency: "CAD",
    banks: [
      b("rbc", "RBC Royal Bank", "RBC", "#003da5"), b("td", "TD Bank", "TD", "#00a651"),
      b("scotiabank", "Scotiabank", "BNS", "#ec111a"), b("bmo", "BMO Bank of Montreal", "BMO", "#0079c1"),
      b("cibc", "CIBC", "CIBC", "#8a1538"), w("interac", "Interac e-Transfer", "INT", "#f5a800"),
    ],
  },
  {
    code: "AU", name: "Australia", flag: "🇦🇺", dial: "+61", currency: "AUD",
    banks: [
      b("cba", "Commonwealth Bank", "CBA", "#ffcc00"), b("westpac", "Westpac", "WBC", "#d5002b"),
      b("nab", "NAB", "NAB", "#c80000"), b("anz", "ANZ", "ANZ", "#0072ac"),
      w("payid", "PayID", "PAYID", "#0a7a42"),
    ],
  },
  {
    code: "TR", name: "Türkiye", flag: "🇹🇷", dial: "+90", currency: "TRY",
    banks: [
      b("ziraat", "Ziraat Bankası", "ZB", "#c8102e"), b("isbank", "İş Bankası", "ISB", "#00539b"),
      b("garanti", "Garanti BBVA", "GAR", "#0a7a42"), b("akbank", "Akbank", "AKB", "#e31837"),
      b("yapi-kredi", "Yapı Kredi", "YKB", "#0b3d5c"), b("halkbank", "Halkbank", "HALK", "#1d4ed8"),
      w("papara", "Papara", "PAP", "#111827"),
    ],
  },
  {
    code: "ID", name: "Indonesia", flag: "🇮🇩", dial: "+62", currency: "IDR",
    banks: [
      w("ovo", "OVO", "OVO", "#4c2a86"), w("dana", "DANA", "DANA", "#108ee9"),
      w("gopay", "GoPay", "GP", "#00aed6"), b("bca", "Bank Central Asia (BCA)", "BCA", "#00539b"),
      b("bri", "Bank Rakyat Indonesia (BRI)", "BRI", "#0b6e4f"), b("mandiri", "Bank Mandiri", "BMRI", "#f5a800"),
      b("bni", "Bank Negara Indonesia (BNI)", "BNI", "#f26522"),
    ],
  },
  {
    code: "PH", name: "Philippines", flag: "🇵🇭", dial: "+63", currency: "PHP",
    banks: [
      w("gcash", "GCash", "GC", "#007dff"), w("maya", "Maya", "MAYA", "#0a7a42"),
      b("bdo", "BDO Unibank", "BDO", "#0b3d5c"), b("bpi", "Bank of the Philippine Islands", "BPI", "#c8102e"),
      b("metrobank", "Metrobank", "MBTC", "#00539b"), b("landbank", "Land Bank of the Philippines", "LBP", "#0b6e4f"),
    ],
  },
  {
    code: "NG", name: "Nigeria", flag: "🇳🇬", dial: "+234", currency: "NGN",
    banks: [
      w("opay", "OPay", "OPAY", "#0a7a42"), w("palmpay", "PalmPay", "PALM", "#6d28d9"),
      b("gtbank", "Guaranty Trust Bank (GTBank)", "GTB", "#f26522"), b("access-ng", "Access Bank", "ACC", "#0b3d5c"),
      b("firstbank-ng", "First Bank of Nigeria", "FBN", "#1b3a6b"), b("uba", "United Bank for Africa (UBA)", "UBA", "#c8102e"),
      b("zenith", "Zenith Bank", "ZEN", "#e31837"),
    ],
  },
  {
    code: "KE", name: "Kenya", flag: "🇰🇪", dial: "+254", currency: "KES",
    banks: [
      w("mpesa", "M-PESA", "MPESA", "#0a7a42"), b("equity-ke", "Equity Bank Kenya", "EQTY", "#8a1538"),
      b("kcb", "KCB Bank", "KCB", "#0b6e4f"), b("coop-ke", "Co-operative Bank of Kenya", "COOP", "#0a7a42"),
      b("absa-ke", "Absa Bank Kenya", "ABSA", "#c8102e"),
    ],
  },
  {
    code: "ZA", name: "South Africa", flag: "🇿🇦", dial: "+27", currency: "ZAR",
    banks: [
      b("fnb", "First National Bank (FNB)", "FNB", "#0a7a42"), b("standard-za", "Standard Bank", "SBK", "#003da5"),
      b("absa-za", "Absa", "ABSA", "#c8102e"), b("nedbank", "Nedbank", "NED", "#0b6e4f"),
      b("capitec", "Capitec Bank", "CAP", "#0b3d5c"),
    ],
  },
  {
    code: "EG", name: "Egypt", flag: "🇪🇬", dial: "+20", currency: "EGP",
    banks: [
      w("vodafone-cash", "Vodafone Cash", "VC", "#e60000"), b("nbe-eg", "National Bank of Egypt", "NBE", "#0b6e4f"),
      b("cib-eg", "Commercial International Bank (CIB)", "CIB", "#0b3d5c"),
      b("banque-misr", "Banque Misr", "BM", "#8a1538"), b("qnb-eg", "QNB Egypt", "QNB", "#5b2d8e"),
    ],
  },
  {
    code: "DE", name: "Germany", flag: "🇩🇪", dial: "+49", currency: "EUR",
    banks: [
      b("deutsche-bank", "Deutsche Bank", "DB", "#0018a8"), b("commerzbank", "Commerzbank", "CBK", "#ffcc00"),
      b("sparkasse", "Sparkasse", "SPK", "#ee0000"), b("ing-de", "ING Germany", "ING", "#ff6200"),
      w("n26", "N26", "N26", "#111827"), w("revolut-de", "Revolut", "REV", "#111827"),
    ],
  },
  {
    code: "FR", name: "France", flag: "🇫🇷", dial: "+33", currency: "EUR",
    banks: [
      b("bnp-paribas", "BNP Paribas", "BNP", "#0a7a42"), b("societe-generale", "Société Générale", "SG", "#e60028"),
      b("credit-agricole", "Crédit Agricole", "CA", "#0b6e4f"), b("la-banque-postale", "La Banque Postale", "LBP", "#1d4ed8"),
      w("revolut-fr", "Revolut", "REV", "#111827"),
    ],
  },
  {
    code: "BR", name: "Brazil", flag: "🇧🇷", dial: "+55", currency: "BRL",
    banks: [
      w("pix", "Pix", "PIX", "#0a7a42"), b("itau", "Itaú Unibanco", "ITAU", "#f26522"),
      b("bradesco", "Bradesco", "BBDC", "#c8102e"), b("banco-do-brasil", "Banco do Brasil", "BB", "#f5d90a"),
      w("nubank", "Nubank", "NU", "#820ad1"),
    ],
  },
  {
    code: "MX", name: "Mexico", flag: "🇲🇽", dial: "+52", currency: "MXN",
    banks: [
      b("bbva-mx", "BBVA México", "BBVA", "#004481"), b("banorte", "Banorte", "BAN", "#c8102e"),
      b("santander-mx", "Santander México", "SAN", "#ec0000"), b("citibanamex", "Citibanamex", "BANA", "#2557d6"),
      w("spei", "SPEI transfer", "SPEI", "#0b6e4f"),
    ],
  },
  {
    code: "LK", name: "Sri Lanka", flag: "🇱🇰", dial: "+94", currency: "LKR",
    banks: [
      b("boc-lk", "Bank of Ceylon", "BOC", "#0b6e4f"), b("peoples-bank", "People's Bank", "PB", "#c8102e"),
      b("commercial-lk", "Commercial Bank of Ceylon", "COMB", "#0b3d5c"),
      b("hnb-lk", "Hatton National Bank", "HNB", "#f5a800"), b("sampath", "Sampath Bank", "SAMP", "#0a7a42"),
    ],
  },
  {
    code: "NP", name: "Nepal", flag: "🇳🇵", dial: "+977", currency: "NPR",
    banks: [
      w("esewa", "eSewa", "eS", "#0a7a42"), w("khalti", "Khalti", "KHL", "#5f259f"),
      b("nabil", "Nabil Bank", "NABIL", "#0b6e4f"), b("global-ime", "Global IME Bank", "GIME", "#c8102e"),
      b("nic-asia", "NIC Asia Bank", "NIC", "#0b3d5c"),
    ],
  },
];

export const DEFAULT_COUNTRY = "PK";

export function countryByCode(code: string | null | undefined): CountryEntry {
  return COUNTRIES.find((c) => c.code === (code ?? "").toUpperCase())
    ?? COUNTRIES.find((c) => c.code === DEFAULT_COUNTRY)!;
}

export function bankByKey(countryCode: string, key: string): BankEntry | undefined {
  return countryByCode(countryCode).banks.find((x) => x.key === key)
    ?? COUNTRIES.flatMap((c) => c.banks).find((x) => x.key === key);
}

/** Legacy rows (before bank_key existed): derive the directory key. */
export function legacyBankKey(type: string, bankName: string): string {
  if (type === "jazzcash" || type === "easypaisa") return type;
  const name = bankName.toLowerCase();
  const hit = COUNTRIES.flatMap((c) => c.banks).find(
    (x) => x.name.toLowerCase() === name || name.includes(x.key.replace(/-/g, " ")));
  return hit?.key ?? "";
}
