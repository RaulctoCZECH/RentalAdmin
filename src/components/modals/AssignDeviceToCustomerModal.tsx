import React from 'react';
import { Customer } from '../../types';
import { RentalAssignmentDrawer } from './RentalAssignmentDrawer';

interface AssignDeviceToCustomerModalProps {
  customer: Customer;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AssignDeviceToCustomerModal: React.FC<AssignDeviceToCustomerModalProps> = (props) => (
  <RentalAssignmentDrawer mode="from-customer" {...props} />
);
