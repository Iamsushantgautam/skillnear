import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('BookingFlow removes checkout payment controls and uses SlideToConfirmBooking with pending payment', () => {
  const src = read('src/pages/booking/BookingFlow.jsx');
  assert.doesNotMatch(src, /SkillNearPayModal/);
  assert.doesNotMatch(src, /PAYMENT_OPTIONS/);
  assert.doesNotMatch(src, /mco-pay-now-btn/);
  assert.doesNotMatch(src, /mco-pay-row/);
  assert.doesNotMatch(src, /sn_pending_demo_checkout/);
  assert.doesNotMatch(src, /Pay Now/);
  assert.match(src, /<SlideToConfirmBooking/);
  assert.match(src, /paymentMethod:\s*'pending'/);
  assert.match(src, /confirmedBookingId/);
  assert.match(src, /<ProviderFindingAnimation/);
});

test('ProviderActiveJobPage completes service first and mounts CollectPaymentPanel strictly after completion', () => {
  const src = read('src/provider-app/ProviderActiveJobPage.jsx');
  assert.doesNotMatch(src, /resolveSelectedPaymentMode/);
  assert.match(src, /import CollectPaymentPanel from '\.\.\/components\/booking\/CollectPaymentPanel'/);
  assert.match(src, /isCompletedBooking[\s\S]*?<CollectPaymentPanel/);
});

test('CollectPaymentPanel requires cash confirmation checkbox and uses Direct UPI QR + UTR verification (zero Razorpay)', () => {
  const src = read('src/components/booking/CollectPaymentPanel.jsx');
  assert.match(src, /\/api\/bookings\/\$\{bookingId\}\/collection/);
  assert.match(src, /cashReceivedConfirmed:\s*true/);
  assert.match(src, /disabled=\{!cashConfirmed/);
  assert.match(src, /\/collection\/utr/);
  assert.match(src, /Pending Admin Verification/);
  assert.match(src, /UPI_MERCHANT_VPA/);
  assert.doesNotMatch(src, /razorpay/i);
  assert.doesNotMatch(src, /Simulate Success/);
  assert.doesNotMatch(src, /DEMO QR/);
  assert.match(src, /Slide to Mark as Paid/);
  assert.match(src, /loadingLabel="Recording payment…"/);
});

test('Customer post-booking screens remove DemoGatewayPayment, Razorpay helper, and standalone gateway files', () => {
  const findingSrc = read('src/pages/booking/ProviderFindingPage.jsx');
  const detailsSrc = read('src/pages/booking/BookingDetailsPage.jsx');
  const summarySrc = read('src/components/booking/PaymentSummary.jsx');
  const cssSrc = read('src/styles/MobileCheckout.css');

  assert.doesNotMatch(findingSrc, /DemoGatewayPayment/);
  assert.doesNotMatch(findingSrc, /PAYMENT_OPTIONS/);
  assert.doesNotMatch(detailsSrc, /DemoGatewayPayment/);
  assert.match(detailsSrc, /<CollectPaymentPanel/);
  assert.match(summarySrc, /isUtrPending/);
  assert.match(summarySrc, /Pending Verification/);
  assert.match(summarySrc, /PaymentStatusText/);
  assert.match(summarySrc, /Payment Pending/);
  // .mco-slider must be declared globally (outside mobile media query)
  const sliderPos = cssSrc.indexOf('.mco-slider-wrap {');
  const desktopMediaPos = cssSrc.indexOf('@media (min-width: 768px)');
  assert.ok(sliderPos > desktopMediaPos, 'Expected .mco-slider* rules outside mobile media query');

  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/utils/razorpayCheckout.js')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/booking/DemoGatewayPayment.jsx')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/payments/SkillNearPayModal.jsx')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/payments/SkillNearPay.css')), false);
  const gatewayDir = path.resolve(process.cwd(), '..', 'gateway');
  assert.equal(
    !fs.existsSync(gatewayDir) || fs.readdirSync(gatewayDir).length === 0,
    true,
    'Expected standalone gateway/ folder to be deleted or completely empty'
  );
});
