import React from 'react';
import SelectedServiceCard from './SelectedServiceCard';
import { resolveItemLeafName, resolveItemCategory } from '../../utils/itemName';
import { buildItemImagePayload, getBookingItemImageSource } from '../../utils/serviceImages';
import '../../styles/BookedServiceSystem.css';

const BookingItemList = ({ booking }) => {
  const currency = booking?.currency || 'INR';
  const categoryObj =
    booking?.service?.categoryId && typeof booking.service.categoryId === 'object'
      ? booking.service.categoryId
      : null;
  const fallbackTitle =
    booking?.variantTitleSnapshot ||
    booking?.service?.title ||
    booking?.serviceTitleSnapshot ||
    categoryObj?.name ||
    'Service booking';
  const items = Array.isArray(booking?.items) ? booking.items : [];
  const totalInr = Number.isFinite(Number(booking?.paymentSummary?.totalPaise))
    ? Number(booking.paymentSummary.totalPaise) / 100
    : Number(booking?.totalPrice ?? booking?.price ?? 0);

  if (items.length === 0) {
    const hourlyRate = Number(booking?.hourlyRateInPaise || 0) / 100;
    const catLabel = resolveItemCategory(null, booking, '');
    const fallbackItem = {
      ...buildItemImagePayload(getBookingItemImageSource(booking)),
      category: catLabel,
      leafName: fallbackTitle,
      serviceTitle: fallbackTitle,
      unitPrice: hourlyRate > 0 ? hourlyRate : totalInr,
      lineTotal: totalInr,
      quantity: 1,
      currency,
      isAvailable: true,
    };
    return (
      <div className="ssc-list">
        <SelectedServiceCard item={fallbackItem} readOnly />
      </div>
    );
  }

  return (
    <div className="ssc-list">
      {items.map((item, idx) => {
        const unitPaise = item?.unitPricePaise;
        const unitInr = Number.isFinite(Number(unitPaise))
          ? Number(unitPaise) / 100
          : Number(item?.unitPrice || 0);
        const qty = Math.max(1, Number(item?.quantity || 1));
        const linePaise = item?.lineTotalPaise;
        const lineInr = Number.isFinite(Number(linePaise))
          ? Number(linePaise) / 100
          : Number.isFinite(Number(item?.lineTotal))
            ? Number(item.lineTotal)
            : unitInr * qty;
        const cardItem = {
          ...item,
          leafName: resolveItemLeafName(item, fallbackTitle),
          category: resolveItemCategory(item, booking, ''),
          ...buildItemImagePayload(item),
          unitPrice: unitInr,
          lineTotal: lineInr,
          quantity: qty,
          currency: item?.currency || currency,
          isAvailable: true,
        };

        return (
          <SelectedServiceCard
            key={item?.serviceItemId || `${item?.service || idx}-${item?.variantId || idx}`}
            item={cardItem}
            readOnly
          />
        );
      })}
    </div>
  );
};

export default BookingItemList;
