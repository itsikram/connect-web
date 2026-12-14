import { sizedImage } from '../../utils/imageUrl';
import React, { Fragment, useState,useEffect } from 'react';
import { showErrorToast } from '../../utils/toastUtils';
import $ from 'jquery'
import { Link,useParams } from 'react-router-dom';
import { getProfilePath } from '../../utils/profilePath';
import api from '../../api/api';
import { useDispatch, useSelector } from 'react-redux';
import checkImgLoading from '../../utils/checkImgLoading';
import ImageSkleton from '../../skletons/connect/ImageSkleton';
import config from "../../config/config.json";
import ReportModal from '../modal/ReportModal';
import RelationshipPickerModal from '../RelationshipPickerModal';
import VerifiedName from '../feed/VerifiedName';
import { getProfileSuccess } from '../../services/actions/profileActions';
const default_pp_src = config?.defaultProfile;


const PFI = (props) => {
    let connect = props.connect
    let myProfile = useSelector(state => state.profile)
    let dispatch = useDispatch()
    let [isPpLoaded, setIsPpLoaded] = useState(false);
    let [profilePic, setProfilePic] = useState(connect.profilePic || default_pp_src);
    let params = useParams();

    let [isConnect, setIsConnect] = useState(false)
    let [isReportOpen, setIsReportOpen] = useState(false)
    let [relationshipOpen, setRelationshipOpen] = useState(false)
    let [isHidden, setIsHidden] = useState(false)

    useEffect(() => {
        myProfile.connects && myProfile.connects.filter(singleConnect => {
            if (singleConnect._id === connect._id) {
                setIsConnect(true)
            }
        })
        checkImgLoading(sizedImage(connect.profilePic, 190), setIsPpLoaded)

                
    },[params])

    useEffect(() => {

        if(isPpLoaded) {
            setProfilePic(connect.profilePic)
        }

    }, [isPpLoaded])


    let connectFullName = connect.fullName ? connect.fullName : connect.user && connect.user.firstName + " " + connect.user.surname




    let handleFrndOptionClick = (e) => {
        let target = e.currentTarget

        $(target).children('.connect-options-menu').toggle()
    }

    let clickRemoveFrndOption = async (e) => {
        try {

            let res = await api.post('/connects/disconnect', {
                profile: connect._id
            })
            if(res.status == 200) {
                if (res.data?.myProfile) {
                    dispatch(getProfileSuccess(res.data.myProfile))
                }
                setIsHidden(true)

            }

        } catch (error) {
            console.log(error)
            showErrorToast(error?.response?.data?.message || 'Could not send the connect request')
        }

    }
    let clickAddFrndOption = async (relationTypes) => {
        try {

            let res = await api.post('/connects/sendRequest/', { profile: connect._id, relationTypes })
            if(res.status == 200) {
                setIsHidden(true)

            }

        } catch (error) {
            console.log(error)
        }
    }
    if (isHidden) return null

    return (
        <>
            <div className='connect-item'>

                <div className='connect-info'>
                    <Link to={getProfilePath(connect)}>
                        <div className='connect-profilePic'>
                            {
                                isPpLoaded ? <img src={sizedImage(profilePic, 190)} alt={connectFullName} referrerPolicy="no-referrer" ></img> : <ImageSkleton />
                            }
                            
                        </div>
                        <div className='connect-details'>
                            <h4 className='connect-name text-capitalize'>
                                <VerifiedName profile={connect}>{connectFullName}</VerifiedName>
                            </h4>
                            {
                                connect.mutual && <span className='connect-mutual'> 20 Mutual Connects</span>
                            }
                            {connect.relationshipTypes?.length > 0 && (
                                <span className='connect-mutual'>{connect.relationshipTypes.join(', ')}</span>
                            )}

                        </div>
                    </Link>


                </div>
                <div className='connect-options' onClick={handleFrndOptionClick}>
                    <i className='far fa-ellipsis-h'></i>

                    <div className='connect-options-menu'>
                        {
                            isConnect ?
                                <div onClick={clickRemoveFrndOption} className='connect-options-menu-item'>
                                    <div className='menu-item-icon'>
                                        <i className="fas fa-user-times"></i>
                                    </div>
                                    <div className='menu-item-text'>Disconnect</div>
                                </div>

                                :
                                <div onClick={() => setRelationshipOpen(true)} className='connect-options-menu-item'>
                                    <div className='menu-item-icon'>
                                        <i className="fas fa-user-plus"></i>
                                    </div>
                                    <div className='menu-item-text'>Add Connect</div>
                                </div>
                        }
                        {connect._id !== myProfile._id && (
                            <div
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsReportOpen(true);
                                }}
                                className='connect-options-menu-item'
                            >
                                <div className='menu-item-icon'>
                                    <i className="fas fa-flag"></i>
                                </div>
                                <div className='menu-item-text'>Report Profile</div>
                            </div>
                        )}

                    </div>

                </div>
            </div>
            {isReportOpen && connect?._id && (
                <ReportModal
                    isOpen={isReportOpen}
                    onRequestClose={() => setIsReportOpen(false)}
                    type="profile"
                    targetId={connect._id}
                    targetLabel={connectFullName || 'this profile'}
                />
            )}
            <RelationshipPickerModal open={relationshipOpen} onClose={() => setRelationshipOpen(false)}
                onSubmit={(types) => { setRelationshipOpen(false); clickAddFrndOption(types); }} />
        </>
    );
}

export default PFI;
