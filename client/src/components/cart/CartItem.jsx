import React from 'react';
import SelectedServiceCard from '../booking/SelectedServiceCard';

const CartItem = ({ item, onIncrement, onDecrement, onRemove, readOnly = false, disabled = false }) => (
  <SelectedServiceCard
    item={item}
    readOnly={readOnly}
    disabled={disabled}
    onIncrement={onIncrement}
    onDecrement={onDecrement}
    onRemove={onRemove}
  />
);

export default CartItem;
