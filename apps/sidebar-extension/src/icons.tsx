import { createContext, useContext } from 'react'
import type { BaseIconProps, PulsoIcon } from 'pulsoicon-react'
import { ArrowDown as PulsoArrowDown } from 'pulsoicon-react/icons/arrow-down'
import { ArrowUp as PulsoArrowUp } from 'pulsoicon-react/icons/arrow-up'
import { Check as PulsoCheck } from 'pulsoicon-react/icons/check'
import { ChevronDown as PulsoChevronDown } from 'pulsoicon-react/icons/chevron-down'
import { ChevronRight as PulsoChevronRight } from 'pulsoicon-react/icons/chevron-right'
import { ClipboardPaste as PulsoClipboardPaste } from 'pulsoicon-react/icons/clipboard-paste'
import { Cloud as PulsoCloud } from 'pulsoicon-react/icons/cloud'
import { ExternalLink as PulsoExternalLink } from 'pulsoicon-react/icons/external-link'
import { Folder as PulsoFolder } from 'pulsoicon-react/icons/folder'
import { FolderInput as PulsoFolderInput } from 'pulsoicon-react/icons/folder-input'
import { FolderOpen as PulsoFolderOpen } from 'pulsoicon-react/icons/folder-open'
import { FolderPlus as PulsoFolderPlus } from 'pulsoicon-react/icons/folder-plus'
import { GripVertical as PulsoGripVertical } from 'pulsoicon-react/icons/grip-vertical'
import { ImageUp as PulsoImageUp } from 'pulsoicon-react/icons/image-up'
import { Keyboard as PulsoKeyboard } from 'pulsoicon-react/icons/keyboard'
import { Laptop as PulsoLaptop } from 'pulsoicon-react/icons/laptop'
import { LayoutPanelTop as PulsoLayoutPanelTop } from 'pulsoicon-react/icons/layout-panel-top'
import { ListChevronsDownUp as PulsoListChevronsDownUp } from 'pulsoicon-react/icons/list-chevrons-down-up'
import { ListChevronsUpDown as PulsoListChevronsUpDown } from 'pulsoicon-react/icons/list-chevrons-up-down'
import { LoaderCircle as PulsoLoaderCircle } from 'pulsoicon-react/icons/loader-circle'
import { LogIn as PulsoLogIn } from 'pulsoicon-react/icons/log-in'
import { Moon as PulsoMoon } from 'pulsoicon-react/icons/moon'
import { Ellipsis as PulsoMoreHorizontal } from 'pulsoicon-react/icons/ellipsis'
import { Palette as PulsoPalette } from 'pulsoicon-react/icons/palette'
import { PanelTopOpen as PulsoPanelTopOpen } from 'pulsoicon-react/icons/panel-top-open'
import { Pencil as PulsoPencil } from 'pulsoicon-react/icons/pencil'
import { Plus as PulsoPlus } from 'pulsoicon-react/icons/plus'
import { RefreshCw as PulsoRefreshCw } from 'pulsoicon-react/icons/refresh-cw'
import { RotateCcw as PulsoRotateCcw } from 'pulsoicon-react/icons/rotate-ccw'
import { Scissors as PulsoScissors } from 'pulsoicon-react/icons/scissors'
import { Search as PulsoSearch } from 'pulsoicon-react/icons/search'
import { Server as PulsoServer } from 'pulsoicon-react/icons/server'
import { Sun as PulsoSun } from 'pulsoicon-react/icons/sun'
import { Trash as PulsoTrash2 } from 'pulsoicon-react/icons/trash'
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

export const ArrowDown = uiIcon(PulsoArrowDown)
export const ArrowUp = uiIcon(PulsoArrowUp)
export const Check = uiIcon(PulsoCheck)
export const ChevronDown = uiIcon(PulsoChevronDown, true)
export const ChevronRight = uiIcon(PulsoChevronRight, true)
export const ClipboardPaste = uiIcon(PulsoClipboardPaste)
export const Cloud = uiIcon(PulsoCloud)
export const ExternalLink = uiIcon(PulsoExternalLink)
export const Folder = uiIcon(PulsoFolder, true)
export const FolderInput = uiIcon(PulsoFolderInput)
export const FolderOpen = uiIcon(PulsoFolderOpen, true)
export const FolderPlus = uiIcon(PulsoFolderPlus)
export const GripVertical = uiIcon(PulsoGripVertical, true)
export const ImageUp = uiIcon(PulsoImageUp)
export const Keyboard = uiIcon(PulsoKeyboard)
export const Laptop = uiIcon(PulsoLaptop)
export const LayoutPanelTop = uiIcon(PulsoLayoutPanelTop)
export const ListChevronsDownUp = uiIcon(PulsoListChevronsDownUp)
export const ListChevronsUpDown = uiIcon(PulsoListChevronsUpDown)
export const LoaderCircle = uiIcon(PulsoLoaderCircle, true)
export const LogIn = uiIcon(PulsoLogIn)
export const Moon = uiIcon(PulsoMoon)
export const MoreHorizontal = uiIcon(PulsoMoreHorizontal)
export const Palette = uiIcon(PulsoPalette)
export const PanelTopOpen = uiIcon(PulsoPanelTopOpen)
export const Pencil = uiIcon(PulsoPencil)
export const Plus = uiIcon(PulsoPlus)
export const RefreshCw = uiIcon(PulsoRefreshCw)
export const RotateCcw = uiIcon(PulsoRotateCcw)
export const Scissors = uiIcon(PulsoScissors)
export const Search = uiIcon(PulsoSearch)
export const Server = uiIcon(PulsoServer)
export const Sun = uiIcon(PulsoSun)
export const Trash2 = uiIcon(PulsoTrash2)
export const X = uiIcon(PulsoX)
