import React from 'react';
import useCartStore from '../../store/useCartStore';
import MobileCheckoutSheet from '../booking/MobileCheckoutSheet';
import Button from '../ui/Button';
import '../../styles/MobileCheckout.css';

/**
 * Reusable global confirmation modal shown whenever a customer tries to add
 * a service/variant from a different category to a non-empty cart.
 * Matches SkillNear's monochrome Soft Minimal dialog/bottom-sheet UI.
 */
const ReplaceCartModal = () => {
  const replacePrompt = useCartStore((s) => s.replacePrompt);
  const replacingCart = useCartStore((s) => s.replacingCart);
  const closeReplacePrompt = useCartStore((s) => s.closeReplacePrompt);
  const confirmReplaceCart = useCartStore((s) => s.confirmReplaceCart);

  if (!replacePrompt) return null;

  const { currentCategory, newCategory, selectedItemName } = replacePrompt;

  return (
    <MobileCheckoutSheet
      open={Boolean(replacePrompt)}
      desktopDialog
      title="Replace cart items?"
      onClose={closeReplacePrompt}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={replacingCart}
            onClick={closeReplacePrompt}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            loading={replacingCart}
            onClick={() => {
              confirmReplaceCart();
            }}
          >
            Replace Cart
          </Button>
        </>
      }
    >
      <p
        style={{
          margin: 0,
          fontSize: '0.92rem',
          lineHeight: 1.55,
          color: 'var(--text-secondary, #666970)',
        }}
      >
        Your cart contains services from{' '}
        <strong style={{ color: 'var(--text-primary, #202020)' }}>{currentCategory}</strong>. To add{' '}
        <strong style={{ color: 'var(--text-primary, #202020)' }}>{selectedItemName}</strong> from{' '}
        <strong style={{ color: 'var(--text-primary, #202020)' }}>{newCategory}</strong>, replace your existing cart items.
      </p>
    </MobileCheckoutSheet>
  );
};

export default ReplaceCartModal;
