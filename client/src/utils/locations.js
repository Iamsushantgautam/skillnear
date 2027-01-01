import data from '../data/indianLocations.json' with { type: 'json' };

export const INDIAN_STATES = data.states;

export const getCitiesByStateCode = (stateCode) => {
  if (!stateCode) return [];
  return data.cities[stateCode] || [];
};

export const findIndianStateByName = (stateName) => {
  if (!stateName) return null;
  const target = String(stateName).trim().toLowerCase();
  return INDIAN_STATES.find((state) => state.name.toLowerCase() === target) || null;
};
