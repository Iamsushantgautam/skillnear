import express from 'express';
import {
    getCart,
    addCartItem,
    replaceCartWithItem,
    setCartItemQuantity,
    removeCartItem,
    clearUserCart,
} from '../controllers/cartController.js';
import { validateCart } from '../controllers/catalogController.js';
import { protect, optionalProtect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.post('/validate', optionalProtect, validateCart);
router.route('/')
    .get(protect, getCart)
    .delete(protect, clearUserCart);

router.post('/replace', protect, replaceCartWithItem);
router.route('/items')
    .post(protect, addCartItem)
    .put(protect, setCartItemQuantity)
    .delete(protect, removeCartItem);

export default router;
