import { createContext, useContext } from 'react'
import type { BaseIconProps, PulsoIcon } from 'pulsoicon-react'
import { CircleAlert as PulsoAlertCircle } from 'pulsoicon-react/icons/circle-alert'
import { TriangleAlert as PulsoAlertTriangle } from 'pulsoicon-react/icons/triangle-alert'
import { ArchiveArrowUp as PulsoArchiveRestore } from 'pulsoicon-react/icons/archive-arrow-up'
import { ArrowDown as PulsoArrowDown } from 'pulsoicon-react/icons/arrow-down'
import { ArrowLeft as PulsoArrowLeft } from 'pulsoicon-react/icons/arrow-left'
import { ArrowRight as PulsoArrowRight } from 'pulsoicon-react/icons/arrow-right'
import { ArrowUp as PulsoArrowUp } from 'pulsoicon-react/icons/arrow-up'
import { ArrowUpDown as PulsoArrowUpDown } from 'pulsoicon-react/icons/arrow-up-down'
import { ArrowUpRight as PulsoArrowUpRight } from 'pulsoicon-react/icons/arrow-up-right'
import { CalendarClock as PulsoCalendarClock } from 'pulsoicon-react/icons/calendar-clock'
import { Check as PulsoCheck } from 'pulsoicon-react/icons/check'
import { CircleCheck as PulsoCheckCircle2 } from 'pulsoicon-react/icons/circle-check'
import { ChevronDown as PulsoChevronDown } from 'pulsoicon-react/icons/chevron-down'
import { ChevronRight as PulsoChevronRight } from 'pulsoicon-react/icons/chevron-right'
import { ChevronsDownUp as PulsoChevronsDownUp } from 'pulsoicon-react/icons/chevrons-down-up'
import { ChevronsUpDown as PulsoChevronsUpDown } from 'pulsoicon-react/icons/chevrons-up-down'
import { Circle as PulsoCircle } from 'pulsoicon-react/icons/circle'
import { CircleAlert as PulsoCircleAlert } from 'pulsoicon-react/icons/circle-alert'
import { CircleQuestionMark as PulsoCircleHelp } from 'pulsoicon-react/icons/circle-question-mark'
import { Clipboard as PulsoClipboard } from 'pulsoicon-react/icons/clipboard'
import { Cloud as PulsoCloud } from 'pulsoicon-react/icons/cloud'
import { CloudDownload as PulsoCloudDownload } from 'pulsoicon-react/icons/cloud-download'
import { CloudUpload as PulsoCloudUpload } from 'pulsoicon-react/icons/cloud-upload'
import { Compass as PulsoCompass } from 'pulsoicon-react/icons/compass'
import { Copy as PulsoCopy } from 'pulsoicon-react/icons/copy'
import { PenLine as PulsoEdit3 } from 'pulsoicon-react/icons/pen-line'
import { ExternalLink as PulsoExternalLink } from 'pulsoicon-react/icons/external-link'
import { Eye as PulsoEye } from 'pulsoicon-react/icons/eye'
import { EyeOff as PulsoEyeOff } from 'pulsoicon-react/icons/eye-off'
import { FingerprintPattern as PulsoFingerprint } from 'pulsoicon-react/icons/fingerprint-pattern'
import { Folder as PulsoFolder } from 'pulsoicon-react/icons/folder'
import { FolderOpen as PulsoFolderOpen } from 'pulsoicon-react/icons/folder-open'
import { FolderPlus as PulsoFolderPlus } from 'pulsoicon-react/icons/folder-plus'
import { FolderTree as PulsoFolderTree } from 'pulsoicon-react/icons/folder-tree'
import { Folders as PulsoFolders } from 'pulsoicon-react/icons/folders'
import { Globe as PulsoGlobe } from 'pulsoicon-react/icons/globe'
import { Earth as PulsoGlobe2 } from 'pulsoicon-react/icons/earth'
import { GripVertical as PulsoGripVertical } from 'pulsoicon-react/icons/grip-vertical'
import { HardDrive as PulsoHardDrive } from 'pulsoicon-react/icons/hard-drive'
import { CircleQuestionMark as PulsoHelpCircle } from 'pulsoicon-react/icons/circle-question-mark'
import { House as PulsoHome } from 'pulsoicon-react/icons/house'
import { ImageDown as PulsoImageDown } from 'pulsoicon-react/icons/image-down'
import { ImageUp as PulsoImageUp } from 'pulsoicon-react/icons/image-up'
import { Info as PulsoInfo } from 'pulsoicon-react/icons/info'
import { KeyRound as PulsoKeyRound } from 'pulsoicon-react/icons/key-round'
import { Keyboard as PulsoKeyboard } from 'pulsoicon-react/icons/keyboard'
import { Languages as PulsoLanguages } from 'pulsoicon-react/icons/languages'
import { Laptop as PulsoLaptop } from 'pulsoicon-react/icons/laptop'
import { LayoutDashboard as PulsoLayoutDashboard } from 'pulsoicon-react/icons/layout-dashboard'
import { LayoutGrid as PulsoLayoutGrid } from 'pulsoicon-react/icons/layout-grid'
import { Link2 as PulsoLink2 } from 'pulsoicon-react/icons/link-2'
import { List as PulsoList } from 'pulsoicon-react/icons/list'
import { LoaderCircle as PulsoLoaderCircle } from 'pulsoicon-react/icons/loader-circle'
import { LogOut as PulsoLogOut } from 'pulsoicon-react/icons/log-out'
import { Menu as PulsoMenu } from 'pulsoicon-react/icons/menu'
import { Moon as PulsoMoon } from 'pulsoicon-react/icons/moon'
import { Palette as PulsoPalette } from 'pulsoicon-react/icons/palette'
import { PanelLeftClose as PulsoPanelLeftClose } from 'pulsoicon-react/icons/panel-left-close'
import { PanelLeftOpen as PulsoPanelLeftOpen } from 'pulsoicon-react/icons/panel-left-open'
import { Plus as PulsoPlus } from 'pulsoicon-react/icons/plus'
import { RefreshCw as PulsoRefreshCw } from 'pulsoicon-react/icons/refresh-cw'
import { RotateCcw as PulsoRotateCcw } from 'pulsoicon-react/icons/rotate-ccw'
import { Scissors as PulsoScissors } from 'pulsoicon-react/icons/scissors'
import { Search as PulsoSearch } from 'pulsoicon-react/icons/search'
import { ShieldCheck as PulsoShieldCheck } from 'pulsoicon-react/icons/shield-check'
import { SlidersVertical as PulsoSliders } from 'pulsoicon-react/icons/sliders-vertical'
import { Square as PulsoSquare } from 'pulsoicon-react/icons/square'
import { Sun as PulsoSun } from 'pulsoicon-react/icons/sun'
import { Trash as PulsoTrash2 } from 'pulsoicon-react/icons/trash'
import { Upload as PulsoUpload } from 'pulsoicon-react/icons/upload'
import { User as PulsoUser } from 'pulsoicon-react/icons/user'
import { X as PulsoX } from 'pulsoicon-react/icons/x'

// Shared by pages and portals so the in-app motion preference also covers icons.
export const IconMotionContext = createContext(true)
type UiIconProps = BaseIconProps & { animated?: boolean }

function uiIcon(Icon: PulsoIcon, still = false) {
  function UiIcon({ animated = !still, ...props }: UiIconProps) {
    const motionEnabled = useContext(IconMotionContext)
    // Loading uses the existing CSS rotation; structural and dense-list icons stay still.
    const enabled = animated && motionEnabled && typeof window !== 'undefined'
      && typeof window.matchMedia === 'function' && !/\bspin\b/.test(props.className ?? '')
    return <Icon {...props} animated={enabled} />
  }
  UiIcon.displayName = Icon.displayName
  return UiIcon
}

export const AlertCircle = uiIcon(PulsoAlertCircle)
export const AlertTriangle = uiIcon(PulsoAlertTriangle)
export const ArchiveRestore = uiIcon(PulsoArchiveRestore)
export const ArrowDown = uiIcon(PulsoArrowDown)
export const ArrowLeft = uiIcon(PulsoArrowLeft)
export const ArrowRight = uiIcon(PulsoArrowRight)
export const ArrowUp = uiIcon(PulsoArrowUp)
export const ArrowUpDown = uiIcon(PulsoArrowUpDown)
export const ArrowUpRight = uiIcon(PulsoArrowUpRight)
export const CalendarClock = uiIcon(PulsoCalendarClock)
export const Check = uiIcon(PulsoCheck)
export const CheckCircle2 = uiIcon(PulsoCheckCircle2)
export const ChevronDown = uiIcon(PulsoChevronDown, true)
export const ChevronRight = uiIcon(PulsoChevronRight, true)
export const ChevronsDownUp = uiIcon(PulsoChevronsDownUp)
export const ChevronsUpDown = uiIcon(PulsoChevronsUpDown)
export const Circle = uiIcon(PulsoCircle, true)
export const CircleAlert = uiIcon(PulsoCircleAlert)
export const CircleHelp = uiIcon(PulsoCircleHelp)
export const Clipboard = uiIcon(PulsoClipboard)
export const Cloud = uiIcon(PulsoCloud)
export const CloudDownload = uiIcon(PulsoCloudDownload)
export const CloudUpload = uiIcon(PulsoCloudUpload)
export const Compass = uiIcon(PulsoCompass)
export const Copy = uiIcon(PulsoCopy)
export const Edit3 = uiIcon(PulsoEdit3)
export const ExternalLink = uiIcon(PulsoExternalLink)
export const Eye = uiIcon(PulsoEye)
export const EyeOff = uiIcon(PulsoEyeOff)
export const Fingerprint = uiIcon(PulsoFingerprint)
export const Folder = uiIcon(PulsoFolder, true)
export const FolderOpen = uiIcon(PulsoFolderOpen, true)
export const FolderPlus = uiIcon(PulsoFolderPlus)
export const FolderTree = uiIcon(PulsoFolderTree)
export const Folders = uiIcon(PulsoFolders)
export const Globe = uiIcon(PulsoGlobe)
export const Globe2 = uiIcon(PulsoGlobe2)
export const GripVertical = uiIcon(PulsoGripVertical, true)
export const HardDrive = uiIcon(PulsoHardDrive)
export const HelpCircle = uiIcon(PulsoHelpCircle)
export const Home = uiIcon(PulsoHome)
export const ImageDown = uiIcon(PulsoImageDown)
export const ImageUp = uiIcon(PulsoImageUp)
export const Info = uiIcon(PulsoInfo)
export const KeyRound = uiIcon(PulsoKeyRound)
export const Keyboard = uiIcon(PulsoKeyboard)
export const Languages = uiIcon(PulsoLanguages)
export const Laptop = uiIcon(PulsoLaptop)
export const LayoutDashboard = uiIcon(PulsoLayoutDashboard)
export const LayoutGrid = uiIcon(PulsoLayoutGrid)
export const Link2 = uiIcon(PulsoLink2)
export const List = uiIcon(PulsoList)
export const LoaderCircle = uiIcon(PulsoLoaderCircle, true)
export const LogOut = uiIcon(PulsoLogOut)
export const Menu = uiIcon(PulsoMenu)
export const Moon = uiIcon(PulsoMoon)
export const Palette = uiIcon(PulsoPalette)
export const PanelLeftClose = uiIcon(PulsoPanelLeftClose)
export const PanelLeftOpen = uiIcon(PulsoPanelLeftOpen)
export const Plus = uiIcon(PulsoPlus)
export const RefreshCw = uiIcon(PulsoRefreshCw)
export const RotateCcw = uiIcon(PulsoRotateCcw)
export const Scissors = uiIcon(PulsoScissors)
export const Search = uiIcon(PulsoSearch)
export const ShieldCheck = uiIcon(PulsoShieldCheck)
export const Sliders = uiIcon(PulsoSliders)
export const Square = uiIcon(PulsoSquare, true)
export const Sun = uiIcon(PulsoSun)
export const Trash2 = uiIcon(PulsoTrash2)
export const Upload = uiIcon(PulsoUpload)
export const User = uiIcon(PulsoUser)
export const X = uiIcon(PulsoX)
