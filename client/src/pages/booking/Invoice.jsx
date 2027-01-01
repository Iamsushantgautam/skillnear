import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, ShieldCheck } from 'lucide-react';
import api from '../../utils/api';
import InvoicePreview from '../../components/booking/InvoicePreview';
import InvoiceDownloadButton from '../../components/booking/InvoiceDownloadButton';
import Button from '../../components/ui/Button';
import { LoadingBoundary, SkeletonText } from '../../components/ui/Skeleton';
import '../../styles/BookedServiceSystem.css';

const Invoice = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api
      .get(`/api/bookings/${id}/invoice`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setInvoice(res.data);
          setErrorMsg('');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        setErrorMsg(
          err?.response?.data?.message ||
            'This invoice has not been issued yet or you do not have permission to view it.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading invoice" className="bs-page">
        <div className="bs-page__inner">
          <div className="bs-inv-sheet" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <SkeletonText loading width="34%" height={22} />
              <SkeletonText loading width="22%" height={16} />
            </div>
            <SkeletonText loading lines={3} width="64%" lastLineWidth="42%" height={13} gap={8} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <SkeletonText loading width="100%" height={16} />
              <SkeletonText loading width="92%" height={14} />
              <SkeletonText loading width="88%" height={14} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <SkeletonText loading width="24%" height={16} />
              <SkeletonText loading width="18%" height={18} />
            </div>
          </div>
        </div>
      </LoadingBoundary>
    );
  }

  const isProviderContext =
    typeof window !== 'undefined' &&
    window.location.pathname.startsWith('/provider-app');

  if (!invoice) {
    return (
      <div className="bs-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <ShieldCheck size={42} color="#52525b" strokeWidth={1.6} aria-hidden="true" />
          <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700 }}>Invoice unavailable</h1>
          <p className="bs-muted-note" style={{ maxWidth: 380 }}>
            {errorMsg || 'This booking invoice is not available.'}
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate(isProviderContext ? '/jobs' : '/bookings')}
          >
            {isProviderContext ? 'Back to Jobs' : 'Back to Service Booked'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="bs-page">
      <div className="bs-page__inner">
        <div className="bs-toolbar no-print">
          <Button
            variant="outline"
            size="sm"
            icon={<ArrowLeft size={15} aria-hidden="true" />}
            onClick={() => navigate(-1)}
          >
            Back
          </Button>

          <div className="bs-toolbar__actions">
            <Button
              variant="outline"
              size="sm"
              icon={<Printer size={15} aria-hidden="true" />}
              onClick={() => window.print()}
            >
              Print
            </Button>
            <InvoiceDownloadButton
              bookingId={id}
              invoiceNumber={invoice.invoiceNumber}
            />
          </div>
        </div>

        <InvoicePreview invoice={invoice} />
      </div>
    </div>
  );
};

export default Invoice;
