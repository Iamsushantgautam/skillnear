import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import { SUPPORT_ISSUE_OPTIONS, SUPPORT_MESSAGE_MAX_LENGTH } from '../../utils/supportIssues';
import { formatBookingDate } from '../../utils/bookingTime';
import { getServiceOrderId } from '../../utils/bookingIds';
import MobileCheckoutSheet from '../booking/MobileCheckoutSheet';
import Button from '../ui/Button';
import Dropdown from '../ui/Dropdown';
import { FieldError } from '../ui/FormField';
import { clearFieldError, extractApiFieldErrors, focusFirstInvalidField } from '../../utils/formErrors';
import '../../styles/BookingSupportChat.css';

const SUPPORT_FIELD_IDS = {
  issueCode: 'bsup-issue',
  bookingId: 'bsup-booking',
  subject: 'bsup-subject',
  description: 'bsup-description',
};

const makeRequestId = () =>
  `sup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const CreateSupportTicketModal = ({
  open,
  initialBookingId = '',
  onClose,
  onCreated,
}) => {
  const [issueCode, setIssueCode] = useState(SUPPORT_ISSUE_OPTIONS[0].code);
  const [bookingId, setBookingId] = useState(initialBookingId || '');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [bookings, setBookings] = useState([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [requestId, setRequestId] = useState(makeRequestId);

  useEffect(() => {
    if (!open) return undefined;
    setBookingId(initialBookingId || '');
    setError('');
    setFieldErrors({});
    setRequestId(makeRequestId());

    let active = true;
    setLoadingBookings(true);
    api
      .get('/api/bookings/mybookings?withMeta=1&limit=30')
      .then(({ data }) => {
        if (!active) return;
        const list = Array.isArray(data)
          ? data
          : Array.isArray(data?.bookings)
            ? data.bookings
            : [];
        setBookings(list);
      })
      .catch(() => {
        if (active) setBookings([]);
      })
      .finally(() => {
        if (active) setLoadingBookings(false);
      });

    return () => {
      active = false;
    };
  }, [open, initialBookingId]);

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (submitting) return;
    const cleanSubject = subject.trim();
    const cleanDesc = description.trim();
    const nextErrors = {};
    if (!issueCode) nextErrors.issueCode = 'Please select an issue category.';
    if (cleanSubject.length < 3) nextErrors.subject = 'Please enter a subject (at least 3 characters).';
    if (cleanDesc.length < 3) nextErrors.description = 'Please describe your issue (at least 3 characters).';
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError('');
      focusFirstInvalidField(nextErrors, SUPPORT_FIELD_IDS);
      return;
    }

    setSubmitting(true);
    setError('');
    setFieldErrors({});
    try {
      const { data } = await api.post('/api/support/tickets', {
        issueCode,
        subject: cleanSubject,
        description: cleanDesc,
        bookingId: bookingId || undefined,
        clientRequestId: requestId,
      });
      toast.success(
        data?.reused
          ? 'Added your message to the existing support ticket.'
          : 'Support ticket created.'
      );
      setSubject('');
      setDescription('');
      onCreated?.(data?.thread);
    } catch (err) {
      const mapped = extractApiFieldErrors(err, {
        fallbackMessage: 'Unable to create support ticket right now. Please try again.',
        messageMatchers: [
          { field: 'issueCode', pattern: /issue\s*category|issueCode/i },
          { field: 'subject', pattern: /subject/i },
          { field: 'description', pattern: /description|message/i },
          { field: 'bookingId', pattern: /booking/i },
        ],
      });
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.formError);
      if (Object.keys(mapped.fieldErrors).length > 0) {
        focusFirstInvalidField(mapped.fieldErrors, SUPPORT_FIELD_IDS);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileCheckoutSheet
      open={open}
      desktopDialog
      title="Create Support Ticket"
      subtitle="Our support team replies privately inside Help Center"
      onClose={() => {
        if (!submitting) onClose?.();
      }}
      footer={
        <>
          <Button
            variant="outline"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={submitting}
            onClick={handleSubmit}
          >
            Submit Ticket
          </Button>
        </>
      }
    >
      <form className="bsup-ticket-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <p className="bsup-error" style={{ borderRadius: 8, border: '1px solid #fecaca' }} role="alert">
            {error}
          </p>
        )}

        <div className="bsup-field">
          <label htmlFor="bsup-issue" className="bsup-field__label">
            Issue category
          </label>
          <Dropdown
            id="bsup-issue"
            value={issueCode}
            disabled={submitting}
            error={fieldErrors.issueCode}
            onChange={(val) => {
              setIssueCode(val);
              setFieldErrors((prev) => clearFieldError(prev, 'issueCode'));
            }}
            options={SUPPORT_ISSUE_OPTIONS.map((opt) => ({
              value: String(opt.code),
              label: opt.label,
            }))}
          />
        </div>

        <div className="bsup-field">
          <label htmlFor="bsup-booking" className="bsup-field__label">
            Related booking (optional)
          </label>
          <Dropdown
            id="bsup-booking"
            value={bookingId}
            loading={loadingBookings}
            disabled={submitting || loadingBookings}
            error={fieldErrors.bookingId}
            placeholder="General inquiry (no specific booking)"
            onChange={(val) => {
              setBookingId(val);
              setFieldErrors((prev) => clearFieldError(prev, 'bookingId'));
            }}
            options={[
              { value: '', label: 'General inquiry (no specific booking)' },
              ...(initialBookingId &&
              !bookings.some((b) => String(b._id) === String(initialBookingId))
                ? [{ value: String(initialBookingId), label: 'Selected booking' }]
                : []),
              ...bookings.map((b) => {
                const cat =
                  b?.service?.categoryId?.name ||
                  b?.service?.category ||
                  b?.serviceTitleSnapshot ||
                  'Booking';
                const refId = b?.serviceId || getServiceOrderId(b) || String(b._id).slice(-6);
                const dateStr = b?.date || b?.createdAt ? formatBookingDate(b.date || b.createdAt) : '';
                return {
                  value: String(b._id),
                  label: `${cat} · ID ${refId}${dateStr ? ` · ${dateStr}` : ''}`,
                };
              }),
            ]}
          />
        </div>

        <div className="bsup-field">
          <label htmlFor="bsup-subject" className="bsup-field__label">
            Subject
          </label>
          <input
            id="bsup-subject"
            type="text"
            maxLength={120}
            aria-invalid={Boolean(fieldErrors.subject)}
            aria-describedby={fieldErrors.subject ? 'bsup-subject-err' : undefined}
            className={`bsup-field__input${fieldErrors.subject ? ' is-invalid' : ''}`}
            placeholder="Brief summary of the issue"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setFieldErrors((prev) => clearFieldError(prev, 'subject'));
            }}
            disabled={submitting}
            required
          />
          <FieldError id="bsup-subject-err" error={fieldErrors.subject} />
          <span className="bsup-field__hint">{subject.length}/120</span>
        </div>

        <div className="bsup-field">
          <label htmlFor="bsup-description" className="bsup-field__label">
            Description
          </label>
          <textarea
            id="bsup-description"
            maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={fieldErrors.description ? 'bsup-description-err' : undefined}
            className={`bsup-field__textarea${fieldErrors.description ? ' is-invalid' : ''}`}
            placeholder="Share details so our support team can help quickly"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setFieldErrors((prev) => clearFieldError(prev, 'description'));
            }}
            disabled={submitting}
            required
          />
          <FieldError id="bsup-description-err" error={fieldErrors.description} />
          <span className="bsup-field__hint">
            {description.length}/{SUPPORT_MESSAGE_MAX_LENGTH}
          </span>
        </div>
      </form>
    </MobileCheckoutSheet>
  );
};

export default CreateSupportTicketModal;
