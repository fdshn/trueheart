import { CoreErrors } from '@chantam.vn/chantam.core-lib/consts';
import { ExceptionFrom } from '@chantam/service.common-lib/exception';

export class ConsentRequiredException extends ExceptionFrom(
  CoreErrors.CONSENT_REQUIRED,
) {}

export class ConsentDocumentOutdatedException extends ExceptionFrom(
  CoreErrors.CONSENT_DOCUMENT_OUTDATED,
) {}

export class ConsentDocumentNotFoundException extends ExceptionFrom(
  CoreErrors.CONSENT_DOCUMENT_NOT_FOUND,
) {}

export class ConsentNotWithdrawableException extends ExceptionFrom(
  CoreErrors.CONSENT_NOT_WITHDRAWABLE,
) {}

export class ConsentDocumentNotDraftException extends ExceptionFrom(
  CoreErrors.CONSENT_DOCUMENT_NOT_DRAFT,
) {}

export class LocationConsentRequiredException extends ExceptionFrom(
  CoreErrors.LOCATION_CONSENT_REQUIRED,
) {}
