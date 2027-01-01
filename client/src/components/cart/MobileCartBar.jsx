import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingBag, ChevronRight } from 'lucide-react';
import useCartStore, { computeCartSummary } from '../../store/useCartStore';
import useCartQuote, { computeCartDisplayTotals } from '../../hooks/useCartQuote';
import { formatMoney } from '../../utils/serviceOptions';

const MobileCartBar = ({ ctaLabel = 'View cart', to = null, onClick = null }) => {
  const navigate = useNavigate();
  const { items, openDrawer } = useCartStore();
  const summary = computeCartSummary(items);
  const { quote } = useCartQuote({ enabled: summary.itemCount > 0 });

  if (summary.itemCount === 0) return null;

  const totals = computeCartDisplayTotals(summary, quote);
  const totalLabel = formatMoney(totals.totalPrice, summary.currency);
  const itemText = `${summary.itemCount} ${summary.itemCount === 1 ? 'item' : 'items'}`;
  const unitText = `${summary.unitCount} ${summary.unitCount === 1 ? 'unit' : 'units'}`;

  const handleAction = () => {
    if (onClick) onClick();
    else if (to) navigate(to);
    else openDrawer();
  };

  return (
    <div className="sn-mobile-cart-wrap" role="region" aria-label="Cart summary">
      <button
        type="button"
        className="sn-mobile-cart-bar"
        onClick={handleAction}
        aria-label={`${ctaLabel}. Total ${totalLabel}, ${itemText}, ${unitText}`}
      >
        <span className="sn-mobile-cart-left">
          <span className="sn-mobile-cart-icon" aria-hidden="true">
            <ShoppingBag size={17} strokeWidth={2} />
          </span>
          <span className="sn-mobile-cart-meta">
            <span className="sn-mobile-cart-total">{totalLabel}</span>
            <span className="sn-mobile-cart-sub">
              {itemText} · {unitText}
            </span>
          </span>
        </span>
        <span className="sn-mobile-cart-cta">
          <span>{ctaLabel}</span>
          <ChevronRight size={15} strokeWidth={2.4} aria-hidden="true" />
        </span>
      </button>
    </div>
  );
};

export default MobileCartBar;
