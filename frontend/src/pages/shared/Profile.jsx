import React, { useState, useRef, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Key } from 'lucide-react';
import api from '../../api/axios';
import { QUERY_KEYS } from '../../api/queryKeys';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { 
  TABS, 
  ProfileHeader,
  PersonalInfoTab,
  FamilyBackgroundTab,
  EducationalBackgroundTab,
  CivilServiceEligibilityTab,
  WorkExperienceTab,
  VerifiedIDsTab,
  DocumentChecklistTab,
  ProfileSidebar,
  PDSDetailModal,
  DocumentPreviewModal,
  loadProfilePhoto,
  saveProfilePhoto,
  loadProfileIDs,
  useEmployeeDocuments,
  mapDocumentsToChecklist,
} from '../../features/profile';

/**
 * Clean Profile Page Orchestrator
 * 
 * Powered by feature-sliced profile modules.
 * Includes PDS details, documents checklist, verified IDs, 
 * signature upload, geolocation workstation card, and password security.
 */
const Profile = () => {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const toast = useToast();
  
  const sigInputRef = useRef(null);
  const photoInputRef = useRef(null);
  const docInputRef = useRef(null);
  const idFileInputRef = useRef(null);
  
  const [activeTab, setActiveTab] = useState('personal');
  const [isUploadingSig, setIsUploadingSig] = useState(false);
  
  // Profile photo stays local: the Employee record has no photo field to save it to.
  const [profilePhoto, setProfilePhoto] = useState(null);
  const [localIDs, setLocalIDs] = useState({});
  const [activeDocUpload, setActiveDocUpload] = useState(null);
  const [activeIDUpload, setActiveIDUpload] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);

  // Modals state for PDS CRUD
  const [activeModal, setActiveModal] = useState(null); // 'personal', 'education', 'work', 'eligibility', 'family'
  const [modalData, setModalData] = useState(null);
  const [modalIndex, setModalIndex] = useState(null);

  // Password change state
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMessage, setPwMessage] = useState(null);
  const [isChangingPw, setIsChangingPw] = useState(false);

  // Fetch current user / employee details
  const { data: me, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: id ? ['employee', id] : [QUERY_KEYS.ME],
    queryFn: () => {
      const endpoint = id ? `employees/${id}/` : 'employees/me/';
      return api.get(endpoint).then(res => res.data);
    }
  });

  const { data: myProfile } = useQuery({
    queryKey: [QUERY_KEYS.ME],
    queryFn: () => api.get('employees/me/').then(res => res.data),
    enabled: !!id
  });

  const targetEmployeeId = id || me?.id;

  const {
    documents,
    uploadDocument,
    deleteDocument,
    verifyDocument,
    isLoading: documentsLoading,
    isError: documentsError,
    refetch: refetchDocuments,
    isUploading,
    isDeleting,
    isVerifying,
  } = useEmployeeDocuments(targetEmployeeId);

  const docsMap = useMemo(() => mapDocumentsToChecklist(documents), [documents]);

  const isOwnProfile = !id || 
    (Boolean(user?.employee_id) && String(user.employee_id) === String(id)) || 
    (Boolean(myProfile?.id) && String(myProfile.id) === String(id));

  const visibleTabs = isOwnProfile 
    ? [...TABS, { id: 'settings', label: 'Security & Settings', icon: Key }]
    : TABS;

  // Check user role and permissions strictly from authenticated session
  const currentUserRole = user?.role ?? '';
  const isHrOrSuperintendent = currentUserRole === 'HR' || currentUserRole === 'SUPERINTENDENT';
  const isAdmin = isHrOrSuperintendent || Boolean(user?.is_superuser);

  // Personal PDS editing, photo changes, and digital signature upload are STRICTLY limited to the account owner
  const canEditProfile = isOwnProfile;
  const canChangePhoto = isOwnProfile;
  const canUploadSignature = isOwnProfile;
  const canVerifyDocs = isAdmin;

  // Keep legacy browser attachments available without treating them as server records.
  const [syncedEmployeeId, setSyncedEmployeeId] = useState(null);
  if (me?.id && syncedEmployeeId !== me.id) {
    setSyncedEmployeeId(me.id);
    setProfilePhoto(loadProfilePhoto(me.id));
    setLocalIDs(loadProfileIDs(me));
  }

  // Update profile mutation
  const updateMutation = useMutation({
    mutationFn: (updatedData) => {
      const endpoint = id ? `employees/${id}/` : 'employees/me/';
      return api.patch(endpoint, updatedData).then((res) => res.data);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(id ? ['employee', id] : [QUERY_KEYS.ME], data);
      queryClient.invalidateQueries({ queryKey: id ? ['employee', id] : [QUERY_KEYS.ME] });
      queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.EMPLOYEES] });
      setActiveModal(null);
      setModalData(null);
      setModalIndex(null);
      toast.success('Profile details saved successfully!');
    },
    onError: (err) => {
      console.error('Update failed:', err);
      toast.error('Failed to update details. Please verify your entries.');
    }
  });

  // Password Change Handler
  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwMessage(null);

    if (!oldPassword || !newPassword || !confirmPassword) {
      setPwMessage({ type: 'error', text: 'All password fields are required.' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    if (newPassword.length < 8) {
      setPwMessage({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }

    setIsChangingPw(true);
    try {
      const response = await api.post('employees/change-password/', {
        old_password: oldPassword,
        new_password: newPassword
      });
      setPwMessage({ type: 'success', text: response.data.message || 'Password updated successfully!' });
      toast.success('Password updated successfully!');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const msg = err.response?.data?.error || err.response?.data?.detail || 'Failed to update password. Verify your old password.';
      setPwMessage({ type: 'error', text: msg });
      toast.error(msg);
    } finally {
      setIsChangingPw(false);
    }
  };

  // E-Signature upload
  const handleSigUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('e_signature', file);

    setIsUploadingSig(true);
    try {
      const endpoint = id ? `employees/${id}/` : 'employees/me/';
      const res = await api.patch(endpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      queryClient.setQueryData(id ? ['employee', id] : ['me'], res.data);
      toast.success('E-Signature uploaded successfully!');
    } catch (err) {
      console.error(err);
      toast.error('Failed to upload signature.');
    } finally {
      setIsUploadingSig(false);
    }
  };

  // Photo change handler
  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (!file || !me?.id) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64 = reader.result;
      setProfilePhoto(base64);
      saveProfilePhoto(me.id, base64);
      toast.success('Profile photo saved in this browser only.');
    };
    reader.readAsDataURL(file);
  };

  // Document Checklist handlers
  const handleDocFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file || !activeDocUpload) return;

    try {
      await uploadDocument({ file, documentType: activeDocUpload });
    } catch {
      // The document hook reports the server error.
    } finally {
      setActiveDocUpload(null);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const triggerDocUpload = (docKey) => {
    setActiveDocUpload(docKey);
    docInputRef.current?.click();
  };

  const handleDeleteDoc = (docKey) => {
    const docItem = docsMap[docKey];
    if (!docItem) return;
    deleteDocument(docItem.id).catch(() => {});
  };

  const handleVerifyDoc = (docKey, newVerifiedStatus) => {
    const docItem = docsMap[docKey];
    if (!docItem) return;
    verifyDocument({ docId: docItem.id, verified: newVerifiedStatus }).catch(() => {});
  };

  const handlePreviewDoc = (doc) => {
    const fileInfo = docsMap[doc.key];
    if (!fileInfo) return;
    setPreviewFile({
      title: doc.name,
      fileName: fileInfo.fileName,
      data: fileInfo.fileData
    });
  };

  // ID scans use the same persisted employee-document contract as checklist files.
  const handleIDFileSelect = async (e) => {
    const file = e.target.files[0];
    if (!file || !activeIDUpload || !me?.id) return;
    try {
      await uploadDocument({ file, documentType: activeIDUpload });
    } catch {
      // The document hook reports the server error.
    } finally {
      setActiveIDUpload(null);
      if (idFileInputRef.current) idFileInputRef.current.value = '';
    }
  };

  const triggerIDUpload = (idKey) => {
    setActiveIDUpload(idKey);
    idFileInputRef.current?.click();
  };

  const handlePreviewIDCard = (item, local = false) => {
    const attachment = local ? localIDs[item.id] : docsMap[item.id];
    setPreviewFile({
      title: item.label,
      fileName: attachment?.fileName,
      data: local ? attachment?.data : attachment?.fileData,
      local,
    });
  };

  const NESTED_FIELD_MAP = {
    education: 'education',
    family: 'family',
    eligibility: 'eligibilities',
    eligibilities: 'eligibilities',
    work: 'work_experience',
    work_experience: 'work_experience',
  };

  // Save Modal Action for PDS CRUD
  const handleSaveModal = () => {
    if (!modalData) return;

    if (activeModal === 'personal') {
      updateMutation.mutate(modalData);
    } else {
      const apiField = NESTED_FIELD_MAP[activeModal] || activeModal;
      const currentList = [...(me?.[apiField] || [])];
      if (modalIndex !== null) {
        currentList[modalIndex] = modalData;
      } else {
        currentList.push(modalData);
      }
      updateMutation.mutate({ [apiField]: currentList });
    }
  };

  const handleDeleteNested = (field, index) => {
    if (window.confirm('Delete this record entry?')) {
      const apiField = NESTED_FIELD_MAP[field] || field;
      const currentList = [...(me?.[apiField] || [])];
      currentList.splice(index, 1);
      updateMutation.mutate({ [apiField]: currentList });
    }
  };

  const handleFieldChange = (key, value) => {
    setModalData((prev) => ({ ...prev, [key]: value }));
  };

  // Profile completion score
  const getProfileCompletion = () => {
    if (!me) return 0;
    const fields = [
      me.first_name, me.last_name, me.email || me.user_details?.email, me.mobile_no,
      me.residential_address, me.tin_no, me.gsis_bp_no, me.position, me.department,
      me.education?.length > 0, me.civil_status, me.date_of_birth
    ];
    const filled = fields.filter(Boolean).length;
    return Math.round((filled / fields.length) * 100);
  };

  const completion = getProfileCompletion();
  const workstation = me?.school_details;
  const latitude = workstation?.latitude;
  const longitude = workstation?.longitude;
  const hasCoordinates = [latitude, longitude].every(value =>
    value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value)),
  ) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;
  const pos = hasCoordinates ? { lat: Number(latitude), lng: Number(longitude) } : null;

  if (isLoading) {
    return (
      <div role="status" className="p-8 flex justify-center gap-3 h-[60vh] items-center text-sm text-slate-600">
        <span aria-hidden="true" className="loading loading-spinner loading-lg text-primary"></span>
        Loading employee profile…
      </div>
    );
  }

  if (isError || !me) {
    return (
      <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" role="alert">
        <h1 className="text-lg font-semibold text-slate-900">Profile unavailable</h1>
        <p className="text-sm text-slate-700">Unable to load this employee profile. Check your connection or access permissions.</p>
        <button type="button" onClick={() => refetch()} disabled={isFetching} className="btn btn-primary btn-sm">
          {isFetching ? 'Retrying...' : 'Retry'}
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto animate-in fade-in duration-[180ms]">
      {/* Hidden File Inputs */}
      <input 
        type="file" 
        ref={photoInputRef}
        onChange={handlePhotoChange}
        accept="image/*"
        className="hidden"
      />
      <input 
        type="file" 
        ref={docInputRef}
        onChange={handleDocFileSelect}
        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
        className="hidden"
      />
      <input 
        type="file" 
        ref={idFileInputRef}
        onChange={handleIDFileSelect}
        accept="image/*,.pdf"
        className="hidden"
      />

      {/* Profile Header Card with Stats */}
      <ProfileHeader 
        me={me}
        profilePhoto={profilePhoto}
        onEditProfile={() => {
          if (!canEditProfile) return;
          setActiveModal('personal');
          setModalData({ ...me });
        }}
        onChangePhoto={() => {
          if (!canChangePhoto) return;
          photoInputRef.current?.click();
        }}
        documents={docsMap}
        completion={completion}
        canEditProfile={canEditProfile}
        canChangePhoto={canChangePhoto}
      />

      {/* Main Content: Left Tabs + Right Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          
          {/* Tabs Navigation */}
          <div className="bg-white rounded-lg border border-slate-200 p-1.5 flex flex-nowrap sm:flex-wrap overflow-x-auto no-scrollbar gap-1 shadow-sm">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 min-h-11 px-3 py-2 rounded-md text-sm font-semibold shrink-0 whitespace-nowrap transition-colors ${
                    isSelected 
                      ? 'bg-primary text-white shadow-sm' 
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tab Panel */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 md:p-6 shadow-sm [&_button]:min-h-11 [&_button]:min-w-11">
            {(activeTab === 'ids' || activeTab === 'documents') && documentsLoading && (
              <p role="status" className="text-sm text-slate-700">Loading attachments...</p>
            )}
            {(activeTab === 'ids' || activeTab === 'documents') && documentsError && (
              <div role="alert" className="mb-4 space-y-2 text-sm text-slate-700">
                <p>Unable to load saved attachments. Attachment changes are unavailable until loading succeeds.</p>
                <button type="button" onClick={() => refetchDocuments()} className="btn min-h-11">Retry attachments</button>
              </div>
            )}
            {activeTab === 'personal' && (
              <PersonalInfoTab 
                me={me}
                canEdit={canEditProfile}
                onEdit={() => {
                  if (!canEditProfile) return;
                  setActiveModal('personal');
                  setModalData({ ...me });
                }}
              />
            )}

            {activeTab === 'family' && (
              <FamilyBackgroundTab 
                me={me}
                canEdit={canEditProfile}
                onAdd={() => {
                  if (!canEditProfile) return;
                  setActiveModal('family');
                  setModalIndex(null);
                  setModalData({ relationship: 'SPOUSE', surname: '', first_name: '', middle_name: '', extension: '', occupation: '', employer: '', date_of_birth: '' });
                }}
                onEdit={(f, idx) => {
                  if (!canEditProfile) return;
                  setActiveModal('family');
                  setModalIndex(idx);
                  setModalData({ ...f });
                }}
                onDelete={(idx) => {
                  if (!canEditProfile) return;
                  handleDeleteNested('family', idx);
                }}
              />
            )}

            {activeTab === 'education' && (
              <EducationalBackgroundTab 
                me={me}
                canEdit={canEditProfile}
                onAdd={() => {
                  if (!canEditProfile) return;
                  setActiveModal('education');
                  setModalIndex(null);
                  setModalData({ level: 'COLLEGE', school_name: '', degree_course: '', period_from: '', period_to: '', highest_level: '', year_graduated: '', honors_received: '' });
                }}
                onEdit={(e, idx) => {
                  if (!canEditProfile) return;
                  setActiveModal('education');
                  setModalIndex(idx);
                  setModalData({ ...e });
                }}
                onDelete={(idx) => {
                  if (!canEditProfile) return;
                  handleDeleteNested('education', idx);
                }}
              />
            )}

            {activeTab === 'eligibility' && (
              <CivilServiceEligibilityTab 
                me={me}
                canEdit={canEditProfile}
                onAdd={() => {
                  if (!canEditProfile) return;
                  setActiveModal('eligibility');
                  setModalIndex(null);
                  setModalData({ service: '', rating: '', date_of_exam: '', place_of_exam: '', license_number: '', validity_date: '' });
                }}
                onEdit={(el, idx) => {
                  if (!canEditProfile) return;
                  setActiveModal('eligibility');
                  setModalIndex(idx);
                  setModalData({ ...el });
                }}
                onDelete={(idx) => {
                  if (!canEditProfile) return;
                  handleDeleteNested('eligibility', idx);
                }}
              />
            )}

            {activeTab === 'work' && (
              <WorkExperienceTab 
                me={me}
                canEdit={canEditProfile}
                onAdd={() => {
                  if (!canEditProfile) return;
                  setActiveModal('work');
                  setModalIndex(null);
                  setModalData({ date_from: '', date_to: '', position_title: '', agency: '', monthly_salary: '', salary_grade: '', status_of_appointment: 'PERMANENT', is_gov_service: false, is_present: false });
                }}
                onEdit={(w, idx) => {
                  if (!canEditProfile) return;
                  setActiveModal('work');
                  setModalIndex(idx);
                  setModalData({ ...w });
                }}
                onDelete={(idx) => {
                  if (!canEditProfile) return;
                  handleDeleteNested('work', idx);
                }}
              />
            )}

            {activeTab === 'ids' && (
              <VerifiedIDsTab 
                me={me}
                documents={docsMap}
                localIDs={localIDs}
                canEdit={canEditProfile && !documentsLoading && !documentsError}
                canVerify={canVerifyDocs && !documentsLoading && !documentsError}
                busy={isUploading || isDeleting || isVerifying}
                unavailable={documentsLoading || documentsError}
                onPreview={handlePreviewIDCard}
                onTriggerUpload={triggerIDUpload}
                onDelete={handleDeleteDoc}
                onVerify={handleVerifyDoc}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentChecklistTab 
                documents={docsMap}
                canEdit={canEditProfile && !documentsLoading && !documentsError}
                canVerify={canVerifyDocs && !documentsLoading && !documentsError}
                busy={isUploading || isDeleting || isVerifying}
                unavailable={documentsLoading || documentsError}
                onPreview={handlePreviewDoc}
                onTriggerUpload={triggerDocUpload}
                onDelete={handleDeleteDoc}
                onVerify={handleVerifyDoc}
              />
            )}

            {activeTab === 'settings' && isOwnProfile && (
              <div className="space-y-6 animate-in fade-in duration-[180ms]">
                <div className="border-b border-slate-200 pb-4">
                  <h3 className="text-base font-bold text-slate-900">Security & Account Settings</h3>
                  <p className="text-xs text-slate-500 mt-1">Change your password.</p>
                </div>

                <form onSubmit={handlePasswordChange} className="max-w-md space-y-4">
                  {pwMessage && (
                    <div className={`p-3 rounded-lg text-xs font-medium ${
                      pwMessage.type === 'success' 
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}>
                      {pwMessage.text}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password</label>
                    <input 
                      type="password" 
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      placeholder="••••••••"
                      className="input input-bordered input-sm rounded-lg w-full text-xs font-mono"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
                    <input 
                      type="password" 
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="input input-bordered input-sm rounded-lg w-full text-xs font-mono"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password</label>
                    <input 
                      type="password" 
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="input input-bordered input-sm rounded-lg w-full text-xs font-mono"
                      required
                    />
                  </div>

                  <button 
                    type="submit" 
                    disabled={isChangingPw}
                    className="btn btn-primary btn-sm"
                  >
                    {isChangingPw ? 'Updating Password...' : 'Update Password'}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar */}
        <ProfileSidebar 
          me={me}
          sigInputRef={sigInputRef}
          onSigUpload={handleSigUpload}
          isUploadingSig={isUploadingSig}
          canUploadSignature={canUploadSignature}
          workstation={workstation}
          pos={pos}
        />
      </div>

      {/* PDS Detail CRUD Modal */}
      <PDSDetailModal 
        activeModal={activeModal}
        modalData={modalData}
        modalIndex={modalIndex}
        onClose={() => {
          setActiveModal(null);
          setModalData(null);
          setModalIndex(null);
        }}
        onFieldChange={handleFieldChange}
        onSave={handleSaveModal}
        isPending={updateMutation.isPending}
      />

      {/* Document / ID Card Preview Modal */}
      <DocumentPreviewModal 
        previewFile={previewFile}
        onClose={() => setPreviewFile(null)}
      />
    </div>
  );
};

export default Profile;
