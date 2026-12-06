import React from 'react';
import { Device } from '../../types';
import { RentalAssignmentDrawer } from './RentalAssignmentDrawer';

interface AssignDeviceModalProps {
  device: Device;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AssignDeviceModal: React.FC<AssignDeviceModalProps> = (props) => (
  <RentalAssignmentDrawer mode="from-device" {...props} />
);
