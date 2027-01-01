import React, { useState } from 'react';
import { Download } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import Button from '../ui/Button';

/**
 * Downloads the authoritative server-generated A4 PDF invoice for a booking.
 * Never builds totals from editable client state.
 */
const InvoiceDownloadButton = ({
  bookingId,
  invoiceNumber = '',
  size = 'sm',
  variant = 'primary',
  label = 'Download PDF',
  disabled = false,
}) => {
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    if (!bookingId || downloading) return;
    setDownloading(true);
    try {
      const response = await api.get(`/api/bookings/${bookingId}/invoice/pdf`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      const safeName = String(invoiceNumber || bookingId).replace(/[^A-Za-z0-9_-]/g, '');
      anchor.download = `SkillNear-Invoice-${safeName}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not download invoice PDF.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Button
      variant={variant}
      size={size}
      loading={downloading}
      disabled={disabled || !bookingId}
      icon={<Download size={14} aria-hidden="true" />}
      onClick={handleDownload}
    >
      {label}
    </Button>
  );
};

export default InvoiceDownloadButton;
