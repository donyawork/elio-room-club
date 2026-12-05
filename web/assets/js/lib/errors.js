// Server error codes → human messages. Native apps keep their own copy of this table.
const MSG = {
  tr: {
    NOT_AUTHENTICATED: 'Oturumunuz kapandı, lütfen tekrar giriş yapın.',
    SESSION_EXPIRED: 'Oturumunuz kapandı, lütfen tekrar giriş yapın.',
    NOT_STAFF: 'Bu numara personel olarak kayıtlı değil.',
    FORBIDDEN: 'Bu işlem için yetkiniz yok.',
    ACCOUNT_BLOCKED: 'Hesabınız kullanıma kapalı. Lütfen salonla iletişime geçin.',
    NOT_A_MEMBER: 'Üyelik bulunamadı.',
    KVKK_REQUIRED: 'Devam etmek için Aydınlatma Metni onayı gerekli.',
    NAME_REQUIRED: 'Lütfen ad soyad girin.',
    BIRTHDAY_INVALID: 'Doğum tarihi geçersiz.',
    PHONE_INVALID: 'Geçerli bir cep numarası girin: 5xx xxx xx xx',
    CUSTOMER_NOT_FOUND: 'Müşteri bulunamadı.',
    AMOUNT_INVALID: 'Geçerli bir tutar girin.',
    PAID_INVALID: 'Ödenen tutar yüklenecek krediden büyük olamaz.',
    INSUFFICIENT_CREDIT: 'Kredi bakiyesi yetersiz.',
    ENTRY_NOT_FOUND: 'Kayıt bulunamadı.',
    ALREADY_REVERSED: 'Bu işlem zaten geri alınmış.',
    GIFT_NOT_AVAILABLE: 'Bu hediye kullanılamaz (kullanılmış veya süresi geçmiş).',
    GIFT_NOT_UNDOABLE: 'Bu hediye artık geri alınamaz.',
    CARD_NOT_FOUND: 'Kart kodu bulunamadı.',
    CARD_IN_USE: 'Bu kart başka bir üyeye bağlı.',
    CARD_REVOKED: 'Bu kart iptal edilmiş.',
    IMPORT_NOT_UNDOABLE: 'Bu içe aktarma geri alınamaz.',
    TIER_THRESHOLDS_DUPLICATE: 'İki seviyenin alt sınırı aynı olamaz.',
    TITLE_REQUIRED: 'Hediye adı gerekli.',
    REFERRAL_INVALID: 'Davet kodu bulunamadı. Kontrol edin ya da boş bırakın.',
    COUNT_INVALID: 'Adet 1 ile 2000 arasında olmalı.',
    CANNOT_CHANGE_SELF: 'Kendi rolünüzü değiştiremez veya kendinizi pasif yapamazsınız.',
    ROLE_INVALID: 'Geçersiz rol.',
    SERVICE_NOT_FOUND: 'Hizmet bulunamadı.',
    CODE_INVALID: 'Kod hatalı veya süresi dolmuş, tekrar deneyin.',
    SMS_FAILED: 'SMS gönderilemedi. Biraz sonra tekrar deneyin.',
    TOO_MANY_REQUESTS: 'Çok fazla deneme yapıldı. Lütfen bir süre bekleyin.',
    NETWORK: 'Bağlantı yok. İnternetinizi kontrol edin.',
    SERVER_ERROR: 'Bir şeyler ters gitti. Lütfen tekrar deneyin.',
  },
  en: {
    NOT_AUTHENTICATED: 'Your session ended. Please sign in again.',
    SESSION_EXPIRED: 'Your session ended. Please sign in again.',
    ACCOUNT_BLOCKED: 'Your account is closed. Please contact the salon.',
    KVKK_REQUIRED: 'Please accept the privacy notice to continue.',
    NAME_REQUIRED: 'Please enter your full name.',
    BIRTHDAY_INVALID: 'Birthday is not valid.',
    PHONE_INVALID: 'Enter a valid mobile number: 5xx xxx xx xx',
    CODE_INVALID: 'Wrong or expired code, try again.',
    SMS_FAILED: 'SMS could not be sent. Try again shortly.',
    TOO_MANY_REQUESTS: 'Too many attempts. Please wait a while.',
    NETWORK: 'No connection. Check your internet.',
    SERVER_ERROR: 'Something went wrong. Please try again.',
  },
};

export function errorText(err, locale = 'tr') {
  const code = err?.code || (err instanceof TypeError ? 'NETWORK' : 'SERVER_ERROR');
  if (code === 'SERVER_ERROR') console.error(err);
  return MSG[locale]?.[code] || MSG.tr[code] || MSG[locale]?.SERVER_ERROR || MSG.tr.SERVER_ERROR;
}
