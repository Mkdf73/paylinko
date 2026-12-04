from app.logging_utils import mask_email, mask_phone
from app.phone import normalize_msisdn


def test_mask_phone_matches_spec():
    assert mask_phone("237690000021") == "+237 6XX XX XX 21"
    assert "0000" not in mask_phone("254712345678")


def test_mask_email():
    assert mask_email("awa@example.com") == "a***@example.com"


def test_normalize_msisdn():
    assert normalize_msisdn("6 90 00 00 21", "237") == "237690000021"
    assert normalize_msisdn("+237690000021", "237") == "237690000021"
    assert normalize_msisdn("00237690000021", "237") == "237690000021"
    assert normalize_msisdn("0712345678", "254") == "254712345678"


def test_email_log_masque_le_lien():
    from app.emails import redact

    assert redact("Lien : http://x/api/download/AbC_12-z ok") == "Lien : http://x/api/download/*** ok"
