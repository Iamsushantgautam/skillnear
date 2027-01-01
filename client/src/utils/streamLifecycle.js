let disconnectHandler = null;

export const registerStreamDisconnectHandler = (fn) => {
  disconnectHandler = fn;
};

export const triggerStreamDisconnect = () => {
  if (typeof disconnectHandler === 'function') {
    return disconnectHandler();
  }
  return Promise.resolve();
};
